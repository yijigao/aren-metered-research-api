# Stellar Testnet demo evidence

`npm run demo` completed successfully on 2026-12-17 with Node.js 24.22.1. Friendbot funded the two demo accounts during setup. The one-command demo reused those accounts, returned unpaid HTTP 402 quotes, and demonstrated both the per-request and UTC daily budget refusals before signing. The scout then bought both synthetic briefs. Both payments returned HTTP 200 with MPP receipts and appeared in the seller's `/sales` view.

The settlement asset was native test XLM via Stellar Asset Contract `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`. Both transactions used Stellar MPP `charge` with pull credentials.

| Endpoint | Test XLM | Confirmed UTC | Ledger | Transaction hash and explorer | Horizon |
| --- | ---: | --- | ---: | --- | --- |
| `/research/opportunities` | 0.02 | 2026-12-17 02:23:59 | 6290117 | [93e1212cb761a85b711ede381dde9d355941a3aa3317b58ef941f2346c49e569](https://stellar.expert/explorer/testnet/tx/93e1212cb761a85b711ede381dde9d355941a3aa3317b58ef941f2346c49e569) | [Transaction JSON](https://horizon-testnet.stellar.org/transactions/93e1212cb761a85b711ede381dde9d355941a3aa3317b58ef941f2346c49e569) |
| `/research/priority` | 0.04 | 2026-12-17 02:24:09 | 6290119 | [3fc91d20ef365281132df5127b42ad175de085b917b2ef1b712e367575604883](https://stellar.expert/explorer/testnet/tx/3fc91d20ef365281132df5127b42ad175de085b917b2ef1b712e367575604883) | [Transaction JSON](https://horizon-testnet.stellar.org/transactions/3fc91d20ef365281132df5127b42ad175de085b917b2ef1b712e367575604883) |

Horizon reported `successful: true` for both hashes. A separate read from the StellarExpert testnet API matched both hashes and ledger numbers. Decoding the explorer's transaction envelopes confirmed a single `transfer` invocation on the native XLM SAC in each, for 200,000 and 400,000 base units respectively.

Run `npm ci` and `npm run demo` to generate fresh evidence. The command prints the new hashes and ledger numbers.

## Clean-install rerun

After `npm ci` in a clean directory, a single `npm run demo` generated the local `.env`, funded both new accounts with Friendbot and completed both payments. The demo matched both receipts on Horizon. A second check decoded each StellarExpert transaction envelope and confirmed the XLM SAC transfer amount.

| Endpoint | Test XLM | Confirmed UTC | Ledger | Transaction hash and explorer | Horizon |
| --- | ---: | --- | ---: | --- | --- |
| `/research/opportunities` | 0.02 | 2026-12-17 02:25:59 | 6290141 | [15cfc19e367b1fc12a58b28df3cc81762d7844dd4f24628393fb141f4926d33b](https://stellar.expert/explorer/testnet/tx/15cfc19e367b1fc12a58b28df3cc81762d7844dd4f24628393fb141f4926d33b) | [Transaction JSON](https://horizon-testnet.stellar.org/transactions/15cfc19e367b1fc12a58b28df3cc81762d7844dd4f24628393fb141f4926d33b) |
| `/research/priority` | 0.04 | 2026-12-17 02:26:04 | 6290142 | [a668f100cf389f019409d5e3da43c5ffa63755644249f2a00e07ea2b3d7a8d00](https://stellar.expert/explorer/testnet/tx/a668f100cf389f019409d5e3da43c5ffa63755644249f2a00e07ea2b3d7a8d00) | [Transaction JSON](https://horizon-testnet.stellar.org/transactions/a668f100cf389f019409d5e3da43c5ffa63755644249f2a00e07ea2b3d7a8d00) |
