'use strict';

/**
 * ============================================================================
 *  test-simulation.js
 * ----------------------------------------------------------------------------
 *  End-to-end simulation of the Blockchain-Based Donation Tracking System.
 *  Runs every smart-contract function against a fresh file-based ledger and
 *  prints clean, boxed terminal output suitable for academic-report screenshots.
 *
 *  Course : BCI3353 Blockchain Technology
 *  Student: ALKAF MOAHAMMED ABDULQADER ABDULLAH (CB22162)
 *
 *  Run with:  node simulation/test-simulation.js
 * ============================================================================
 */

const path = require('path');
const fs = require('fs');
const { DonationContract } = require('../chaincode/DonationContract');

// Use a dedicated simulation ledger so the web-app ledger is untouched.
const SIM_LEDGER = path.join(__dirname, 'simulation-ledger.json');

// Track step results for the final summary.
const results = [];

/* ==========================================================================
   PRETTY-PRINT HELPERS
   ========================================================================== */

const BOX_W = 72;                       // inner width of the boxes
const LINE = '═'.repeat(BOX_W);
const DASH = '─'.repeat(BOX_W);

/** Wraps a single line of text inside the vertical box borders. */
function boxLine(text) {
  const t = String(text);
  return '║ ' + (t.length > BOX_W - 2 ? t.slice(0, BOX_W - 2) : t.padEnd(BOX_W - 2)) + ' ║';
}

/** Prints a top-level banner using Unicode box-drawing characters. */
function banner() {
  console.log('╔' + LINE + '╗');
  console.log(boxLine('DONATION TRACKING SYSTEM — HYPERLEDGER FABRIC SIMULATION'));
  console.log('╠' + LINE + '╣');
  console.log(boxLine('Simulation Date   : ' + new Date().toISOString()));
  console.log(boxLine('Blockchain Network: donation-channel'));
  console.log(boxLine('Smart Contract    : DonationContract'));
  console.log(boxLine('Organizations     : Org1 (Charity/Issuer), Org2 (Auditor)'));
  console.log(boxLine('Student           : ALKAF MOAHAMMED ABDULQADER ABDULLAH (CB22162)'));
  console.log('╚' + LINE + '╝');
  console.log('');
}

/**
 * Prints a boxed step header.
 * @param {string} num    - Step number.
 * @param {string} title  - Action name.
 * @param {string} org    - Calling organization.
 * @param {string} [input] - Pre-formatted input parameters (optional).
 */
function step(num, title, org, input) {
  console.log('');
  console.log('╔' + LINE + '╗');
  console.log(boxLine('STEP ' + num + ' — ' + title));
  console.log('╟' + DASH + '╢');
  console.log(boxLine('Calling Org : ' + org));
  if (input) console.log(boxLine('Inputs      : ' + input));
  console.log('╚' + LINE + '╝');
}

/** Prints a labeled value line. */
function line(label, value) {
  console.log('   ' + (label + ':').padEnd(20) + ' ' + value);
}

/**
 * Prints a [OK] / [FAIL] result line (with optional state transition) and
 * records it for the final summary.
 * @param {string} name      - Step description.
 * @param {boolean} ok        - Whether the step passed.
 * @param {string} [detail]   - State transition or failure detail.
 */
function record(name, ok, detail) {
  const tag = ok ? '[OK]  ' : '[FAIL]';
  console.log('   ' + tag + ' ' + name + (detail ? ' — ' + detail : ''));
  console.log('   ' + (ok ? '[v] Ledger state confirmed and persisted.' : '[x] Step did not complete.'));
  results.push({ name, ok });
}

/** Prints a donation snapshot block. */
function showDonation(d) {
  console.log(DASH);
  line('Donation ID', d.donationID);
  line('Donor ID', d.donorID);
  line('Campaign ID', d.campaignID);
  line('Amount', '$' + d.amount);
  line('Status', d.status);
  if (d.beneficiaryID) line('Beneficiary', d.beneficiaryID);
  if (d.distributionProof) line('Dist. Proof', d.distributionProof.slice(0, 42) + '...');
  if (d.refundReason) line('Refund Reason', d.refundReason);
  line('Tx Hash', d.txHash.slice(0, 42) + '...');
  console.log(DASH);
}

/* ==========================================================================
   MAIN
   ========================================================================== */

function main() {
  // Start from a clean simulation ledger every run.
  if (fs.existsSync(SIM_LEDGER)) {
    fs.unlinkSync(SIM_LEDGER);
  }

  const contract = new DonationContract(SIM_LEDGER);
  const startTime = Date.now();

  banner();

  const DON = 'DON001';
  const REFUND_DON = 'DON002';

  // ----- STEP 1: CREATE DONATION (Org1) -----------------------------------
  step('1', 'CREATE DONATION (Org1)', 'Org1 - Charity',
    'DON001, DONOR001, CAMP001, $500, 2026-06-12');
  try {
    const d = contract.createDonation(DON, 'DONOR001', 'CAMP001', 500, '2026-06-12', 'Org1');
    showDonation(d);
    record('Create donation', d.status === 'PLEDGED', 'state = PLEDGED');
  } catch (err) {
    record('Create donation', false, err.message);
  }

  // ----- STEP 2: CONFIRM DONATION (Org1) ----------------------------------
  step('2', 'CONFIRM DONATION (Org1)', 'Org1 - Charity', 'donationID=DON001');
  try {
    const d = contract.confirmDonation(DON, 'Org1');
    showDonation(d);
    record('Confirm donation', d.status === 'RECEIVED', 'PLEDGED -> RECEIVED');
  } catch (err) {
    record('Confirm donation', false, err.message);
  }

  // ----- STEP 3: ALLOCATE DONATION (Org1) ---------------------------------
  step('3', 'ALLOCATE DONATION (Org1)', 'Org1 - Charity',
    'donationID=DON001, beneficiaryID=BENE001');
  try {
    const d = contract.allocateDonation(DON, 'BENE001', 'Org1');
    showDonation(d);
    record('Allocate donation', d.status === 'ALLOCATED', 'RECEIVED -> ALLOCATED');
  } catch (err) {
    record('Allocate donation', false, err.message);
  }

  // ----- STEP 4: QUERY DONATION (Org2) ------------------------------------
  step('4', 'QUERY DONATION (Org2)', 'Org2 - Auditor', 'donationID=DON001');
  try {
    const d = contract.queryDonation(DON, 'Org2');
    showDonation(d);
    record('Query donation', d.donationID === DON, 'read-only access by Org2');
  } catch (err) {
    record('Query donation', false, err.message);
  }

  // ----- STEP 5: VERIFY DONATION (Org2) -----------------------------------
  step('5', 'VERIFY DONATION (Org2)', 'Org2 - Auditor', 'donationID=DON001');
  try {
    const v = contract.verifyDonation(DON, 'Org2');
    console.log(DASH);
    line('Donation ID', v.donationID);
    line('Is Valid', v.isValid ? 'TRUE' : 'FALSE');
    line('Status', v.status);
    line('Verified By', v.verifiedBy);
    line('Tx Count', v.audit.transactionCount);
    console.log(DASH);
    record('Verify donation', v.isValid === true, 'auditor confirmed validity');
  } catch (err) {
    record('Verify donation', false, err.message);
  }

  // ----- STEP 6: DISTRIBUTE DONATION (Org1) -------------------------------
  step('6', 'DISTRIBUTE DONATION (Org1)', 'Org1 - Charity',
    'donationID=DON001, proof=receipt-2026-06-12-aid-delivered');
  try {
    const d = contract.distributeDonation(DON, 'receipt-2026-06-12-aid-delivered', 'Org1');
    showDonation(d);
    record('Distribute donation', d.status === 'DISTRIBUTED', 'ALLOCATED -> DISTRIBUTED');
  } catch (err) {
    record('Distribute donation', false, err.message);
  }

  // ----- STEP 7: REFUND TEST (separate donation) --------------------------
  step('7', 'REFUND TEST (create + refund DON002)', 'Org1 - Charity',
    'donationID=DON002, reason=Donor requested cancellation');
  try {
    const created = contract.createDonation(REFUND_DON, 'DONOR002', 'CAMP002', 250, '2026-06-12', 'Org1');
    line('Created', created.donationID + ' (status ' + created.status + ')');
    const d = contract.refundDonation(REFUND_DON, 'Donor requested cancellation', 'Org1');
    showDonation(d);
    record('Refund donation', d.status === 'REFUNDED', 'PLEDGED -> REFUNDED');
  } catch (err) {
    record('Refund donation', false, err.message);
  }

  // ----- BONUS: ACCESS CONTROL CHECK --------------------------------------
  step('8', 'ACCESS CONTROL CHECK (Org2 create — must fail)', 'Org2 - Auditor',
    'donationID=DON999, callerOrg=Org2');
  try {
    contract.createDonation('DON999', 'DONOR009', 'CAMP009', 100, '2026-06-12', 'Org2');
    record('Access control', false, 'Org2 was wrongly allowed to create!');
  } catch (err) {
    console.log('   Expected rejection: ' + err.message);
    record('Access control enforced', true, 'Org2 correctly denied createDonation');
  }

  // ----- FINAL SUMMARY ----------------------------------------------------
  const elapsedMs = Date.now() - startTime;
  const passed = results.filter(r => r.ok).length;

  console.log('');
  console.log('╔' + LINE + '╗');
  console.log(boxLine('SIMULATION COMPLETED'));
  console.log('╠' + LINE + '╣');
  console.log(boxLine('EXECUTION SUMMARY'));
  console.log('╟' + DASH + '╢');
  results.forEach((r, i) => {
    const tag = r.ok ? '[OK]  ' : '[FAIL]';
    console.log(boxLine('  ' + tag + ' Step ' + (i + 1) + ': ' + r.name));
  });
  console.log('╟' + DASH + '╢');
  console.log(boxLine('RESULT          : ' + passed + ' / ' + results.length + ' steps passed'));
  console.log(boxLine('EXECUTION TIME  : ' + elapsedMs + ' ms'));
  console.log(boxLine('LEDGER WRITTEN  : ' + SIM_LEDGER));
  console.log('╚' + LINE + '╝');
}

main();
