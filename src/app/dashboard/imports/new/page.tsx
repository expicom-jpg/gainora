import InvoiceCsvPreview from "./invoice-csv-preview";
import FinancialCsvLocal from "./financial-csv-local";
export default function NewImportPage() {
 return <main className="page"><div className="eyebrow">Profit Audit</div><h1>Økonomisk import og Profit Audit</h1><p className="lead">Økonomisk overblik og konkrete undersøgelsespunkter baseret på den valgte fil.</p>
 <div className="notice">Lokal analyse er endnu begrænset til anonymiserede eller syntetiske testdata. Ingen fiktive virksomheder oprettes. Serverupload og kundelagring afventer sikkerhedsfrigivelse.</div><FinancialCsvLocal/><div id="invoice-csv"><InvoiceCsvPreview/></div></main>;
}
