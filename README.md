# Blockchain-Based Donation Tracking System

**Course:** BCI3353 Blockchain Technology
**Type:** Individual Final Assessment (45%)
**Student:** ALKAF MOAHAMMED ABDULQADER ABDULLAH (CB22162)

A final-year university project that **simulates a Hyperledger Fabric environment**
using Node.js, Express, HTML, CSS, and JavaScript. It tracks charitable donations
through their full on-chain lifecycle using a **file-based ledger** (`backend/ledger.json`)
— no real Fabric network is required.

> This project simulates Hyperledger Fabric. The ledger is a JSON file, the
> chaincode is a JavaScript class, and the "Fabric SDK Gateway" is an Express server.

---

## Project Description

The system models a charity donation channel with **two organizations**:

| Org   | Role                          | Permissions                                   |
|-------|-------------------------------|-----------------------------------------------|
| Org1  | Charity Organization (Issuer) | Create, Confirm, Allocate, Distribute, Refund |
| Org2  | Auditor (Verifier)            | Query, Verify, View all (read-only)           |

### Donation Lifecycle

```
None → PLEDGED → RECEIVED → ALLOCATED → DISTRIBUTED
                    └──────────────┐
        PLEDGED / RECEIVED → REFUNDED   (alternative terminal state)
```

The ledger stores:

- `worldState.donations` — the current state of every donation
- `transactions[]` — an immutable, append-only transaction log (each entry has a
  cryptographic `txID` and `txHash`)

---

## Folder Structure

```
donation-tracking-system/
├── chaincode/
│   └── DonationContract.js     # Smart contract (chaincode)
├── backend/
│   ├── server.js               # Express backend (Fabric SDK gateway simulation)
│   └── ledger.json             # Simulated blockchain ledger (auto-created)
├── frontend/
│   ├── index.html              # Main UI
│   ├── styles.css              # Professional styling
│   └── app.js                  # Frontend logic
├── simulation/
│   └── test-simulation.js      # Runs all smart-contract functions end-to-end
├── package.json
└── README.md
```

---

## Installation

Requires **Node.js 16+**.

```bash
# from the project root
npm install
```

This installs Express (the only runtime dependency). Alternatively:

```bash
npm install express
```

---

## How to Run the Simulation (terminal output for screenshots)

Runs every smart-contract function end-to-end against a fresh ledger and prints
clean, boxed output with an `[OK]` summary:

```bash
node simulation/test-simulation.js
```

or:

```bash
npm run simulate
```

The simulation executes:

1. **Create Donation** (Org1) — `None → PLEDGED`
2. **Confirm Donation** (Org1) — `PLEDGED → RECEIVED`
3. **Allocate Donation** (Org1) — `RECEIVED → ALLOCATED`
4. **Query Donation** (Org2)
5. **Verify Donation** (Org2)
6. **Distribute Donation** (Org1) — `ALLOCATED → DISTRIBUTED`
7. **Refund Test** (Org1) — create + refund a separate donation
8. **Access-control check** — Org2 is correctly denied a create

---

## How to Run the Web App

```bash
node backend/server.js
```

or:

```bash
npm start
```

Then open: **http://localhost:3000**

From the web interface you can:

- Switch the **acting organization** (Org1 / Org2) with a live colored badge
- Perform all **7 lifecycle operations** through tabbed forms
- Generate a mock SHA-256 `txHash` on the create form
- Watch the **Transaction Output** panel update after every operation
- View all donations (world state) and the full transaction history as cards
- Inspect the raw JSON API response for each call

---

## REST API Endpoints

| Method | Endpoint                          | Smart-contract function     | Access      |
|--------|-----------------------------------|-----------------------------|-------------|
| POST   | `/api/donation/create`            | `createDonation`            | Org1        |
| POST   | `/api/donation/confirm`           | `confirmDonation`           | Org1        |
| POST   | `/api/donation/allocate`          | `allocateDonation`          | Org1        |
| POST   | `/api/donation/distribute`        | `distributeDonation`        | Org1        |
| POST   | `/api/donation/refund`            | `refundDonation`            | Org1        |
| POST   | `/api/donation/query`             | `queryDonation`             | Org1 & Org2 |
| POST   | `/api/donation/verify`            | `verifyDonation`            | Org2        |
| GET    | `/api/donations/all?callerOrg=Org1`     | `getAllDonations`     | Org1 & Org2 |
| GET    | `/api/transactions/history?callerOrg=Org1` | `getTransactionHistory` | Org1 & Org2 |
| GET    | `/api/ledger/raw`                 | full ledger dump            | —           |
| GET    | `/api/health`                     | health/uptime check         | —           |

HTTP status codes: `200` success, `400` validation/invalid state, `403` access
denied, `404` donation not found, `500` unexpected server error.

Every endpoint returns a uniform envelope:

```json
{ "success": true, "data": { ... }, "error": null }
```

---

## Access Control

Enforced as the **first line** of every smart-contract function via an
`ACCESS_RULES` map:

```js
const ACCESS_RULES = {
  createDonation:        ['Org1'],
  confirmDonation:       ['Org1'],
  allocateDonation:      ['Org1'],
  distributeDonation:    ['Org1'],
  refundDonation:        ['Org1'],
  queryDonation:         ['Org1', 'Org2'],
  verifyDonation:        ['Org2'],
  getAllDonations:       ['Org1', 'Org2'],
  getTransactionHistory: ['Org1', 'Org2']
};
```

If an organization calls a function it is not permitted to use, the contract
throws an access-denied error and no state changes.

---

## Blockchain Integrity (Hash Chaining)

Each transaction in the immutable log carries:

- `txID` — a random identifier (`crypto.randomBytes(8)`)
- `txHash` — a SHA-256 hash of the transaction's contents
- `previousTxHash` — the `txHash` of the **preceding** transaction

Because every hash incorporates the previous one, the transactions form a true
**cryptographic chain**: altering any earlier entry changes its hash and breaks
every entry that follows it — exactly how tamper-evidence works on a real
blockchain. The first transaction links to a genesis hash (`0x000…0`).

---

## Screenshots / Demo Images

Screenshots for the academic report (web UI per tab, the Transaction Output
drawer, the access-control rejection, and the simulation terminal output) are
stored in the `screenshots/` folder of the submission package.

Recommended captures:

- Each lifecycle tab (Create → Confirm → Allocate → Distribute) as **Org1**
- **Query** and **Verify** results as **Org2** (interface turns blue)
- **View All** — donations table + transaction timeline
- **Access-control rejection** — Org2 attempting `createDonation` (red error)
- The **simulation** terminal output (`node simulation/test-simulation.js`)
- Optional: the dark-mode theme toggle

---

## Notes

- The ledger file `backend/ledger.json` is created automatically on first use.
- The simulation writes to its own `simulation/simulation-ledger.json` so it does
  not interfere with the web app's ledger.
- To reset the web app's data, simply delete `backend/ledger.json`.
- The server reads `process.env.PORT` and falls back to `3000`. To run on a
  different port: `PORT=3080 node backend/server.js` (or
  `$env:PORT=3080; node backend/server.js` in PowerShell on Windows).

---

## Author

**ALKAF MOAHAMMED ABDULQADER ABDULLAH**
Matric ID: **CB22162**
Course: **BCI3353 Blockchain Technology** — Individual Final Assessment (45%)
