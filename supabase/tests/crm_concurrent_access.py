"""Multi-session PostgreSQL regression. Run only on the disposable CI database."""
import os
import queue
import subprocess
import threading
import time

assert os.environ.get("PGHOST") in {"localhost", "127.0.0.1"}
assert os.environ.get("PGDATABASE") in {"gainora_test", "gainora_crm_upgrade_test"}
assert os.environ.get("PGUSER") == "postgres"
ARGS = ["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1"]

A = "00000000-0000-4000-8000-000000000701"
B = "00000000-0000-4000-8000-000000000702"
M = "00000000-0000-4000-8000-000000000703"
PA = "00000000-0000-4000-8000-000000000711"
PB = "00000000-0000-4000-8000-000000000712"
AA = "00000000-0000-4000-8000-000000000721"
AB = "00000000-0000-4000-8000-000000000722"
CVR = "99000701"
MARK = "CRM_TEST_DONE"

def sql(statement):
    result = subprocess.run(ARGS, input=statement.rstrip(";") + ";\n", check=True, text=True,
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=15)
    return result.stdout.strip()


class Session:
    def __init__(self, name):
        self.name = name
        self.proc = subprocess.Popen(ARGS, env={**os.environ, "PGAPPNAME": name},
                                     text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                     stderr=subprocess.STDOUT, bufsize=1)
        self.lines = queue.Queue()
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self):
        for line in self.proc.stdout:
            self.lines.put(line.rstrip("\n"))
        self.lines.put(None)

    def send(self, command):
        self.proc.stdin.write(command.rstrip(";") + ";\n\\echo " + MARK + "\n")
        self.proc.stdin.flush()

    def result(self, seconds=15):
        result = []
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            line = self.lines.get(timeout=max(0.1, end-time.monotonic()))
            if line is None:
                raise RuntimeError(f"{self.name} exited: {result}")
            if line == MARK:
                return "\n".join(result)
            result.append(line)
        raise TimeoutError(self.name)

    def run(self, statement):
        self.send(statement)
        return self.result()

    def close(self):
        if self.proc.poll() is None:
            self.proc.terminate()
            self.proc.wait(timeout=5)


def wait_for_lock(session):
    for _ in range(60):
        waiting = sql("select count(*) from pg_stat_activity "
                      f"where application_name='{session.name}' "
                      "and wait_event_type='Lock' and wait_event='advisory'")
        if waiting == "1":
            return
        if session.proc.poll() is not None or not session.lines.empty():
            raise AssertionError(f"{session.name} finished instead of waiting")
        time.sleep(0.1)
    raise AssertionError(f"{session.name} did not wait for advisory lock")


def card(actor, lead, rev, note="Synthetic follow-up"):
    return f"select public.crm_save_company_card('{actor}','{lead}',{rev},'Synthetic contact','fixture@example.invalid','','{note}','2027-01-05')"


def capture(actor, cvr, assignee=None):
    target = f",'{assignee}'" if assignee else ""
    return f"select outcome from public.crm_capture_verified_cvr('{actor}','{cvr}','Synthetic company','{{}}',now(){target})"


def revocation_first(disable, restore, query, expected, label):
    revoker, writer = Session("crm-ci-revoker"), Session("crm-ci-writer")
    try:
        revoker.run("begin; " + disable)
        writer.run("begin; set local role service_role")
        writer.send(query)
        wait_for_lock(writer)
        revoker.run("commit")
        result = writer.result()
        assert result == expected, (label, result)
        writer.run("commit")
    finally:
        revoker.close()
        writer.close()
    sql(restore)
    print("PASS revocation first:", label, flush=True)


assert sql("select current_database()") == os.environ["PGDATABASE"]
sql(f"""
insert into public.partners(id,name,partner_type,status) values
 ('{PA}','Synthetic Partner A','other','active'),('{PB}','Synthetic Partner B','other','active');
insert into public.partner_agents(id,partner_id,name,active) values
 ('{AA}','{PA}','Synthetic Agent A',true),('{AB}','{PB}','Synthetic Agent B',true);
insert into private.crm_sellers(user_id,partner_agent_id,enabled) values
 ('{A}','{AA}',true),('{B}','{AB}',true);
insert into private.crm_assignment_managers(user_id,enabled) values ('{M}',true);
""")
lead = sql(f"begin; set local role service_role; "
           f"select lead_id from public.crm_register_pilot_candidate('{A}','{CVR}','Synthetic company','{{}}',now()); commit;")
assert len(lead) == 36, lead
assert sql("begin; set local role service_role; " + card(A, lead, 0) + "; commit") == "saved"
# A different PostgreSQL connection reads the committed row, not UI or session memory.
assert sql(f"begin; set local role service_role; select revision from public.crm_get_company_card('{A}','{lead}'); commit") == "1"
assert sql(f"begin; set local role service_role; select count(*) from public.crm_get_company_card('{B}','{lead}'); commit") == "0"
print("PASS committed card survives connection change; cross-seller read denied", flush=True)

revocation_first(f"update private.crm_sellers set enabled=false where user_id='{A}'",
                 f"update private.crm_sellers set enabled=true where user_id='{A}'",
                 capture(A, "99000702"), "not_authorized", "seller capture")
revocation_first(f"update private.crm_assignment_managers set enabled=false where user_id='{M}'",
                 f"update private.crm_assignment_managers set enabled=true where user_id='{M}'",
                 card(M, lead, 1), "unavailable", "manager card")
revocation_first(f"update public.partner_agents set active=false where id='{AA}'",
                 f"update public.partner_agents set active=true where id='{AA}'",
                 card(A, lead, 1), "unavailable", "agent card")
revocation_first(f"update public.partners set status='paused' where id='{PA}'",
                 f"update public.partners set status='active' where id='{PA}'",
                 capture(A, "99000703"), "not_authorized", "partner capture")
revocation_first(f"update public.leads set crm_seller_user_id='{B}' where id='{lead}'",
                 f"update public.leads set crm_seller_user_id='{A}' where id='{lead}'",
                 card(A, lead, 1), "unavailable", "lead owner card")

# A write admitted first commits before the revocation can commit.
writer, revoker = Session("crm-ci-first-writer"), Session("crm-ci-second-revoker")
try:
    writer.run("begin; set local role service_role")
    assert writer.run(card(A, lead, 1, "Synthetic committed-before-revocation")) == "saved"
    revoker.run("begin")
    revoker.send(f"update private.crm_sellers set enabled=false where user_id='{A}'")
    wait_for_lock(revoker)
    writer.run("commit")
    revoker.result()
    revoker.run("commit")
finally:
    writer.close()
    revoker.close()
assert sql("begin; set local role service_role; " + card(A, lead, 2) + "; commit") == "unavailable"
assert sql(f"select count(*) from private.crm_company_card_events where lead_id='{lead}'") == "2"
assert sql(f"select revision from private.crm_company_cards where lead_id='{lead}'") == "2"
assert sql("select count(*) from public.leads where cvr_number in ('99000702','99000703')") == "0"
sql(f"update private.crm_sellers set enabled=true where user_id='{A}'")
print("PASS write-first order; revocation blocks later write; audit preserved", flush=True)

assert sql("begin isolation level repeatable read; set local role service_role; "
           + card(A, lead, 2) + "; commit") == "unavailable"
assert sql("begin isolation level repeatable read; set local role service_role; "
           + capture(A, "99000704") + "; commit") == "not_authorized"
assert sql(f"select count(*) from private.crm_company_card_events where lead_id='{lead}'") == "2"
assert sql("select count(*) from public.leads where cvr_number='99000704'") == "0"
print("PASS fail-closed stale-snapshot isolation; no unauthorized audit or row", flush=True)
