# Import Security

## Pilot formats and release gate
- CSV for local synthetic preview.
- XLSX is explicitly disabled until a safe audited parser with bounded archive expansion and cell validation is approved.
- Raw upload routes remain blocked. Removing the dormant ExcelJS parser removes its vulnerable unzipper dependency; it does not authorize raw upload or live customer data.

## Initial limits
- Maximum upload size: 5 MB
- Authenticated users only
- User must belong to the selected organization
- Local synthetic preview only; raw server uploads remain blocked
- Preview does not persist financial rows
- Unsupported file types are rejected

## Production rule
Preview and validation may be developed with synthetic data.
Permanent storage of real customer financial data remains blocked until REAL_CUSTOMER_DATA_READY is approved.

## Next controls
- canonical column mapping
- formula/cell-type hardening
- malware/content scanning where appropriate
- private object storage
- retention/deletion job
- import audit event
