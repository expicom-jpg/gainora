"""Logical dump/restore rehearsal confined to GitHub's disposable PG17 service.

Usage: python3 supabase/tests/crm_backup_restore.py pre|post
No hosted connection, persistent backup, role recreation or artifact upload.
"""
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

TARGETS = {
    "pre": ("gainora_crm_backup_source_test", "gainora_crm_upgrade_test"),
    "post": ("gainora_crm_upgrade_test", "gainora_crm_restore_test"),
}
phase = sys.argv[1] if len(sys.argv) == 2 else ""
container = os.environ.get("CRM_CI_POSTGRES_CONTAINER", "")
if (phase not in TARGETS or os.environ.get("GITHUB_ACTIONS") != "true"
        or os.environ.get("PGHOST") != "localhost"
        or os.environ.get("PGUSER") != "postgres"
        or os.environ.get("PGPASSWORD") != "synthetic-ci-only"
        or not re.fullmatch(r"[a-f0-9]{64}", container)):
    raise SystemExit("REFUSED: this test is for the disposable GitHub PG17 container only")

source, target = TARGETS[phase]
docker = ["docker", "exec", "-i", container]
socket = ["-h", "/var/run/postgresql", "-U", "postgres"]

def psql(db, sql):
    result = subprocess.run(docker + ["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1",
                             *socket, "-d", db],
                            input=sql, text=True, capture_output=True, timeout=30)
    if result.returncode:
        # Only fixed synthetic CI database fixtures are handled here.
        print(result.stderr, file=sys.stderr, flush=True)
        result.check_returncode()
    return result.stdout.strip()

tables = ["public.partners", "public.partner_agents", "public.leads",
          "private.crm_sellers", "private.crm_assignment_managers", "private.crm_capture_events",
          "private.crm_pilot_candidates"]
sigs = ["public.crm_capture_verified_cvr(uuid,text,text,jsonb,timestamptz,uuid)",
        "public.crm_capture_sellers(uuid)", "public.crm_list_leads(uuid)",
        "public.crm_list_pilot_candidates(uuid)",
        "public.crm_register_pilot_candidate(uuid,text,text,jsonb,timestamptz,uuid)"]
if phase == "post":
    tables += ["private.crm_company_cards", "private.crm_company_card_events"]
    sigs += ["public.crm_get_company_card(uuid,uuid)",
             "public.crm_save_company_card(uuid,uuid,integer,text,text,text,text,date)",
             "private.crm_company_card_allowed(uuid,uuid)"]

roles = ["anon", "authenticated", "service_role"]
privileges = ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER", "MAINTAIN"]

def fingerprint(db):
    result = {}
    for rel in tables:
        # Fixed test tables; compare complete deterministic record snapshots, never print row content.
        result[rel] = psql(db, f"""select count(*) || ':' ||
          md5(coalesce(string_agg(to_jsonb(t)::text, E'\\n' order by to_jsonb(t)::text),''))
          from {rel} t;""")
    # Include the baseline table so the prior preservation test after pre-restore cannot self-seed.
    result["baseline"] = psql(db, """select count(*) || ':' ||
      md5(coalesce(string_agg(to_jsonb(t)::text, E'\\n' order by to_jsonb(t)::text),''))
      from crm_upgrade_fixture.baseline t;""")
    vals = ",".join("('" + rel + "')" for rel in tables)
    rolevals = ",".join("('" + role + "')" for role in roles)
    privvals = ",".join("('" + priv + "')" for priv in privileges)
    sigvals = ",".join("('" + sig + "')" for sig in sigs)
    result["table_grants"] = psql(db, f"""select rel,role_name,priv,
      has_table_privilege(role_name,rel,priv)
      from (values {vals}) r(rel) cross join (values {rolevals}) a(role_name)
      cross join (values {privvals}) p(priv) order by rel,role_name,priv;""")
    result["column_grants"] = psql(db, f"""select rel,role_name,attname,priv,
      has_column_privilege(role_name,rel,attname,priv)
      from (values {vals}) r(rel)
      join pg_attribute at on at.attrelid=to_regclass(rel) and at.attnum>0 and not at.attisdropped
      cross join (values {rolevals}) a(role_name)
      cross join (values ('SELECT'),('INSERT'),('UPDATE'),('REFERENCES')) p(priv)
      order by rel,role_name,attname,priv;""")
    result["rls"] = psql(db, f"""select rel,relrowsecurity,relforcerowsecurity
      from (values {vals}) r(rel) join pg_class c on c.oid=to_regclass(rel) order by rel;""")
    result["rpcs"] = psql(db, f"""select sig,role_name,prosecdef,has_function_privilege(role_name,sig,'EXECUTE')
      from (values {sigvals}) f(sig) join pg_proc p on p.oid=to_regprocedure(sig)
      cross join (values {rolevals}) a(role_name) order by sig,role_name;""")
    result["guards"] = psql(db, f"""select rel,tgname,tgenabled,pg_get_triggerdef(t.oid)
      from (values {vals}) r(rel) join pg_trigger t on t.tgrelid=to_regclass(rel)
      where not t.tgisinternal order by rel,tgname;""")
    return result

identity = psql(source, "select current_database() || ':' || current_setting('server_version_num');")
if not re.fullmatch(re.escape(source) + r":17[0-9]{4}", identity):
    raise SystemExit("REFUSED: unexpected synthetic test database/version")
before = fingerprint(source)
if phase == "pre":
    if any(not before[t].startswith("1:") for t in tables) or not before["baseline"].startswith("7:"):
        raise AssertionError("Missing historical synthetic fixtures before dump")
else:
    expected_counts = dict(zip(tables, [2, 2, 1, 2, 1, 1, 1, 1, 2]))
    if any(not before[t].startswith(f"{n}:") for t, n in expected_counts.items()):
        raise AssertionError("Missing persisted synthetic CRM records before dump")
    if len(before["guards"].splitlines()) != 5:
        raise AssertionError("Expected five access guards before dump")
if len(before["rls"].splitlines()) != len(tables) or len(before["rpcs"].splitlines()) != len(sigs) * len(roles):
    raise AssertionError("Missing expected RLS/RPC metadata")

# Source and destination are fixed names inside the same disposable container.
# No --no-acl or --no-owner: preserve the database's access grants and ownership.
# Cluster roles already exist in this isolated service; this does not rehearse restoring globals.
with tempfile.TemporaryDirectory(prefix="gainora-crm-ci-") as work:
    dump = Path(work) / "crm.dump"
    with dump.open("xb") as stream:
        subprocess.run(docker + ["pg_dump", *socket, "-d", source, "-Fc"],
                       stdout=stream, check=True, timeout=60)
    if dump.stat().st_size <= 0:
        raise AssertionError("Empty archive")
    subprocess.run(docker + ["createdb", *socket, "-T", "template0", target],
                   check=True, timeout=30)
    with dump.open("rb") as stream:
        subprocess.run(docker + ["pg_restore", *socket, "-d", target,
                                 "--exit-on-error", "--single-transaction"],
                       stdin=stream, check=True, timeout=60)
    restored = fingerprint(target)
    diffs = [k for k in before if before[k] != restored[k]]
    if diffs:
        raise AssertionError("Restore mismatch in " + ", ".join(diffs))
    if fingerprint(source) != before:
        raise AssertionError("Dump/restore changed its source fixture")
    print(f"PASS {phase} logical restore: {len(tables)} CRM tables, baseline, effective ACL/RLS/RPC and guards; {dump.stat().st_size} bytes", flush=True)

if phase == "post":
    result = psql(target, (Path(__file__).parent / "crm_restored_access.sql").read_text())
    print(result, flush=True)
    if "PASS restored seller isolation, stale revision, revocation and append-only audit" not in result:
        raise AssertionError("Restored behavior checks did not complete")
    if fingerprint(target) != restored or fingerprint(source) != before:
        raise AssertionError("Restored behavioral test changed source or target snapshots")
    print("PASS restored access test rolled back and source snapshot unchanged", flush=True)
