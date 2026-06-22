'use strict';

/**
 * ============================================================================
 *  DonationContract.js
 * ----------------------------------------------------------------------------
 *  Smart Contract (Chaincode) for the Blockchain-Based Donation Tracking System
 *
 *  Course      : BCI3353 Blockchain Technology
 *  Project     : Blockchain-Based Donation Tracking System
 *  Student     : ALKAF MOAHAMMED ABDULQADER ABDULLAH (CB22162)
 *
 *  This file SIMULATES Hyperledger Fabric chaincode using a file-based ledger
 *  (backend/ledger.json). It does NOT connect to a real Fabric network.
 *
 *  The ledger has two top-level structures:
 *    - worldState.donations : current state of every donation (the "world state")
 *    - transactions[]        : an immutable, append-only transaction log
 *
 *  ENTITIES
 *  --------
 *  Donor     : donorID, donorName, donorEmail, walletAddress
 *  Campaign  : campaignID, campaignName, targetAmount, charityID, status, createdAt
 *  Donation  : donationID, donorID, campaignID, amount, donationDate, status, txHash
 *
 *  DONATION STATE LIFECYCLE
 *  ------------------------
 *      None -> PLEDGED -> RECEIVED -> ALLOCATED -> DISTRIBUTED
 *
 *  Alternative terminal state:
 *      PLEDGED / RECEIVED -> REFUNDED
 *
 *  Only Org1 (Charity / Issuer) may mutate state.
 *  Org2 (Auditor / Verifier) may only query and verify.
 * ============================================================================
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/**
 * Access control map.
 * Maps each smart-contract function name to the list of organizations
 * that are permitted to invoke it. This is enforced by _validateAccess()
 * as the FIRST line of every contract function.
 */
const ACCESS_RULES = {
  createDonation: ['Org1'],
  confirmDonation: ['Org1'],
  allocateDonation: ['Org1'],
  distributeDonation: ['Org1'],
  refundDonation: ['Org1'],
  queryDonation: ['Org1', 'Org2'],
  verifyDonation: ['Org2'],
  getAllDonations: ['Org1', 'Org2'],
  getTransactionHistory: ['Org1', 'Org2']
};

/**
 * Valid donation lifecycle states.
 */
const STATES = {
  NONE: 'None',
  PLEDGED: 'PLEDGED',
  RECEIVED: 'RECEIVED',
  ALLOCATED: 'ALLOCATED',
  DISTRIBUTED: 'DISTRIBUTED',
  REFUNDED: 'REFUNDED'
};

/**
 * Absolute path to the simulated ledger file (backend/ledger.json).
 * Resolved relative to this file so it works regardless of CWD.
 */
const LEDGER_PATH = path.join(__dirname, '..', 'backend', 'ledger.json');

/**
 * DonationContract
 * ----------------
 * Simulates a Hyperledger Fabric smart contract. Each public method mirrors a
 * chaincode transaction. State is persisted to backend/ledger.json.
 */
class DonationContract {
  /**
   * @param {string} [ledgerPath] - Optional override for the ledger file path.
   */
  constructor(ledgerPath = LEDGER_PATH) {
    this.ledgerPath = ledgerPath;
  }

  // ==========================================================================
  //  PRIVATE HELPER METHODS
  // ==========================================================================

  /**
   * Reads the ledger from disk. If the file does not exist (or is empty),
   * a fresh ledger structure is initialized and written.
   * @returns {{worldState: {donations: Object}, transactions: Array}} ledger
   * @private
   */
  _readLedger() {
    try {
      if (!fs.existsSync(this.ledgerPath)) {
        const fresh = this._initLedger();
        this._writeLedger(fresh);
        return fresh;
      }
      const raw = fs.readFileSync(this.ledgerPath, 'utf8');
      if (!raw || raw.trim() === '') {
        const fresh = this._initLedger();
        this._writeLedger(fresh);
        return fresh;
      }
      return JSON.parse(raw);
    } catch (err) {
      throw new Error(`Failed to read ledger: ${err.message}`);
    }
  }

  /**
   * Returns a brand-new, empty ledger structure.
   * @returns {{worldState: {donations: Object}, transactions: Array, metadata: Object}}
   * @private
   */
  _initLedger() {
    return {
      metadata: {
        network: 'donation-channel',
        chaincode: 'DonationContract',
        createdAt: new Date().toISOString()
      },
      worldState: {
        donations: {}
      },
      transactions: []
    };
  }

  /**
   * Persists the ledger to disk in pretty-printed JSON.
   * @param {Object} ledger - The full ledger object to write.
   * @private
   */
  _writeLedger(ledger) {
    try {
      const dir = path.dirname(this.ledgerPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.ledgerPath, JSON.stringify(ledger, null, 2), 'utf8');
    } catch (err) {
      throw new Error(`Failed to write ledger: ${err.message}`);
    }
  }

  /**
   * Genesis hash used as the previousTxHash of the very first transaction.
   * @private
   */
  static get GENESIS_HASH() {
    return '0x' + '0'.repeat(64);
  }

  /**
   * Appends an immutable entry to the transaction log.
   *
   * Each entry receives a cryptographically random transaction ID
   * (`crypto.randomBytes(8)`) and a SHA-256 `txHash` that binds the
   * transaction's contents together (Fabric-style). To form a true
   * cryptographic chain, the hash also incorporates `previousTxHash` — the
   * hash of the immediately preceding transaction — so any tampering with an
   * earlier entry invalidates every entry that follows it.
   *
   * @param {Object} ledger     - The ledger object (mutated in place).
   * @param {string} type       - Transaction type, e.g. 'CREATE_DONATION'.
   * @param {string} donationID - The donation this transaction concerns.
   * @param {Object} data       - Arbitrary payload describing the change.
   * @param {string} callerOrg  - The organization that invoked the function.
   * @returns {Object} The transaction record that was appended.
   * @private
   */
  _logTransaction(ledger, type, donationID, data, callerOrg) {
    const txID = crypto.randomBytes(8).toString('hex');
    const timestamp = new Date().toISOString();

    // Link this transaction to the previous one to form a hash chain.
    const lastTx = ledger.transactions[ledger.transactions.length - 1];
    const previousTxHash = lastTx ? lastTx.txHash : DonationContract.GENESIS_HASH;

    // Build a deterministic SHA-256 hash of the transaction contents,
    // including the previous hash so the chain is tamper-evident.
    const payload = JSON.stringify({
      txID, type, donationID, data, callerOrg, timestamp, previousTxHash
    });
    const txHash = crypto.createHash('sha256').update(payload).digest('hex');

    const record = {
      txID,
      txHash,
      previousTxHash,
      type,
      donationID,
      callerOrg,
      timestamp,
      data
    };

    ledger.transactions.push(record);
    return record;
  }

  /**
   * Enforces the access-control map. Throws if the calling organization is not
   * permitted to invoke the given function. This is the FIRST line of every
   * public contract method.
   * @param {string} functionName - The contract function being invoked.
   * @param {string} callerOrg    - The organization attempting the call.
   * @throws {Error} If access is denied or the function is unknown.
   * @private
   */
  _validateAccess(functionName, callerOrg) {
    const allowed = ACCESS_RULES[functionName];
    if (!allowed) {
      throw new Error(`Unknown function "${functionName}" — no access rule defined.`);
    }
    if (!callerOrg) {
      throw new Error(`Access denied: callerOrg is required for "${functionName}".`);
    }
    if (!allowed.includes(callerOrg)) {
      throw new Error(
        `Access denied: "${callerOrg}" is not authorized to call "${functionName}". ` +
        `Allowed: [${allowed.join(', ')}].`
      );
    }
  }

  /**
   * Validates that all required fields are present and non-empty.
   * @param {Object} fields - Map of fieldName -> value.
   * @throws {Error} If any field is missing/empty.
   * @private
   */
  _requireFields(fields) {
    for (const [name, value] of Object.entries(fields)) {
      if (value === undefined || value === null || String(value).trim() === '') {
        throw new Error(`Validation failed: field "${name}" is required.`);
      }
    }
  }

  /**
   * Generates a mock SHA-256 transaction hash for a donation.
   * @param {string} donationID
   * @param {string|number} amount
   * @param {string} donationDate
   * @returns {string} A 64-char hex hash prefixed with "0x".
   * @private
   */
  _generateTxHash(donationID, amount, donationDate) {
    const nonce = crypto.randomBytes(8).toString('hex');
    const data = `${donationID}|${amount}|${donationDate}|${nonce}`;
    return '0x' + crypto.createHash('sha256').update(data).digest('hex');
  }

  // ==========================================================================
  //  PUBLIC SMART CONTRACT FUNCTIONS
  // ==========================================================================

  /**
   * Creates a new donation and records a PLEDGED transaction.
   * Access: Org1 only.
   * State transition: None -> PLEDGED.
   * @param {string} donationID   - Unique donation identifier.
   * @param {string} donorID      - The donor making the pledge.
   * @param {string} campaignID   - The campaign being donated to.
   * @param {number|string} amount - Donation amount (> 0).
   * @param {string} donationDate - ISO date string of the pledge.
   * @param {string} callerOrg    - Must be 'Org1'.
   * @returns {Object} The created donation record.
   * @throws {Error} If access is denied, a required field is missing, the
   *                 amount is not a positive number, or the donationID exists.
   * @access Org1
   */
  createDonation(donationID, donorID, campaignID, amount, donationDate, callerOrg) {
    this._validateAccess('createDonation', callerOrg);

    this._requireFields({ donationID, donorID, campaignID, amount, donationDate });

    const numericAmount = Number(amount);
    if (isNaN(numericAmount) || numericAmount <= 0) {
      throw new Error('Validation failed: "amount" must be a positive number.');
    }

    const ledger = this._readLedger();

    if (ledger.worldState.donations[donationID]) {
      throw new Error(`Donation "${donationID}" already exists. donationID must be unique.`);
    }

    const txHash = this._generateTxHash(donationID, numericAmount, donationDate);
    const now = new Date().toISOString();

    const donation = {
      donationID,
      donorID,
      campaignID,
      amount: numericAmount,
      donationDate,
      status: STATES.PLEDGED,
      txHash,
      beneficiaryID: null,
      distributionProof: null,
      refundReason: null,
      createdAt: now,
      updatedAt: now,
      history: [{ status: STATES.PLEDGED, at: now, by: callerOrg }]
    };

    ledger.worldState.donations[donationID] = donation;
    const tx = this._logTransaction(ledger, 'CREATE_DONATION', donationID, {
      donorID,
      campaignID,
      amount: numericAmount,
      status: STATES.PLEDGED,
      txHash
    }, callerOrg);

    this._writeLedger(ledger);

    return { ...donation, _tx: tx };
  }

  /**
   * Confirms that donation funds have been received.
   * Access: Org1 only.
   * State transition: PLEDGED -> RECEIVED.
   * @param {string} donationID
   * @param {string} callerOrg - Must be 'Org1'.
   * @returns {Object} The updated donation record.
   * @throws {Error} If access is denied, the donationID is missing, the
   *                 donation does not exist, or it is not in the PLEDGED state.
   * @access Org1
   */
  confirmDonation(donationID, callerOrg) {
    this._validateAccess('confirmDonation', callerOrg);
    this._requireFields({ donationID });

    const ledger = this._readLedger();
    const donation = ledger.worldState.donations[donationID];

    if (!donation) {
      throw new Error(`Donation "${donationID}" not found.`);
    }
    if (donation.status !== STATES.PLEDGED) {
      throw new Error(
        `Invalid state transition: cannot confirm a donation in state "${donation.status}". ` +
        `Expected "${STATES.PLEDGED}".`
      );
    }

    const now = new Date().toISOString();
    donation.status = STATES.RECEIVED;
    donation.updatedAt = now;
    donation.history.push({ status: STATES.RECEIVED, at: now, by: callerOrg });

    const tx = this._logTransaction(ledger, 'CONFIRM_DONATION', donationID, {
      status: STATES.RECEIVED
    }, callerOrg);

    this._writeLedger(ledger);
    return { ...donation, _tx: tx };
  }

  /**
   * Allocates a received donation to a specific beneficiary.
   * Access: Org1 only.
   * State transition: RECEIVED -> ALLOCATED.
   * @param {string} donationID
   * @param {string} beneficiaryID - The beneficiary receiving the funds.
   * @param {string} callerOrg     - Must be 'Org1'.
   * @returns {Object} The updated donation record.
   * @throws {Error} If access is denied, a required field is missing, the
   *                 donation does not exist, or it is not in the RECEIVED state.
   * @access Org1
   */
  allocateDonation(donationID, beneficiaryID, callerOrg) {
    this._validateAccess('allocateDonation', callerOrg);
    this._requireFields({ donationID, beneficiaryID });

    const ledger = this._readLedger();
    const donation = ledger.worldState.donations[donationID];

    if (!donation) {
      throw new Error(`Donation "${donationID}" not found.`);
    }
    if (donation.status !== STATES.RECEIVED) {
      throw new Error(
        `Invalid state transition: cannot allocate a donation in state "${donation.status}". ` +
        `Expected "${STATES.RECEIVED}".`
      );
    }

    const now = new Date().toISOString();
    donation.status = STATES.ALLOCATED;
    donation.beneficiaryID = beneficiaryID;
    donation.updatedAt = now;
    donation.history.push({ status: STATES.ALLOCATED, at: now, by: callerOrg });

    const tx = this._logTransaction(ledger, 'ALLOCATE_DONATION', donationID, {
      beneficiaryID,
      status: STATES.ALLOCATED
    }, callerOrg);

    this._writeLedger(ledger);
    return { ...donation, _tx: tx };
  }

  /**
   * Marks an allocated donation as distributed, recording a proof hash.
   * Access: Org1 only.
   * State transition: ALLOCATED -> DISTRIBUTED.
   * @param {string} donationID
   * @param {string} distributionProof - Proof of distribution (hashed & stored).
   * @param {string} callerOrg         - Must be 'Org1'.
   * @returns {Object} The updated donation record.
   * @throws {Error} If access is denied, a required field is missing, the
   *                 donation does not exist, or it is not in the ALLOCATED state.
   * @access Org1
   */
  distributeDonation(donationID, distributionProof, callerOrg) {
    this._validateAccess('distributeDonation', callerOrg);
    this._requireFields({ donationID, distributionProof });

    const ledger = this._readLedger();
    const donation = ledger.worldState.donations[donationID];

    if (!donation) {
      throw new Error(`Donation "${donationID}" not found.`);
    }
    if (donation.status !== STATES.ALLOCATED) {
      throw new Error(
        `Invalid state transition: cannot distribute a donation in state "${donation.status}". ` +
        `Expected "${STATES.ALLOCATED}".`
      );
    }

    const now = new Date().toISOString();
    const proofHash = '0x' + crypto.createHash('sha256').update(String(distributionProof)).digest('hex');

    donation.status = STATES.DISTRIBUTED;
    donation.distributionProof = proofHash;
    donation.updatedAt = now;
    donation.history.push({ status: STATES.DISTRIBUTED, at: now, by: callerOrg });

    const tx = this._logTransaction(ledger, 'DISTRIBUTE_DONATION', donationID, {
      distributionProof: proofHash,
      status: STATES.DISTRIBUTED
    }, callerOrg);

    this._writeLedger(ledger);
    return { ...donation, _tx: tx };
  }

  /**
   * Returns the full details of a single donation. No state change.
   * Access: Org1 and Org2.
   * @param {string} donationID
   * @param {string} callerOrg
   * @returns {Object} The donation record.
   * @throws {Error} If access is denied, the donationID is missing, or the
   *                 donation does not exist.
   * @access Org1, Org2
   */
  queryDonation(donationID, callerOrg) {
    this._validateAccess('queryDonation', callerOrg);
    this._requireFields({ donationID });

    const ledger = this._readLedger();
    const donation = ledger.worldState.donations[donationID];

    if (!donation) {
      throw new Error(`Donation "${donationID}" not found.`);
    }
    return donation;
  }

  /**
   * Auditor verification of a donation. Returns validity plus full audit info.
   * Access: Org2 only.
   * No state change.
   * @param {string} donationID
   * @param {string} callerOrg - Must be 'Org2'.
   * @returns {Object} { isValid, donationID, status, audit, ... }
   * @throws {Error} If access is denied or the donationID is missing.
   * @access Org2
   */
  verifyDonation(donationID, callerOrg) {
    this._validateAccess('verifyDonation', callerOrg);
    this._requireFields({ donationID });

    const ledger = this._readLedger();
    const donation = ledger.worldState.donations[donationID];

    if (!donation) {
      return {
        isValid: false,
        donationID,
        reason: 'Donation not found on ledger.'
      };
    }

    // Gather every transaction that touched this donation (the audit trail).
    const relatedTx = ledger.transactions.filter(t => t.donationID === donationID);

    // A donation is considered valid if it exists, has a txHash, and has a
    // consistent, non-empty status history.
    const isValid = Boolean(donation.txHash) &&
      Array.isArray(donation.history) &&
      donation.history.length > 0 &&
      Object.values(STATES).includes(donation.status);

    return {
      isValid,
      donationID,
      status: donation.status,
      verifiedBy: callerOrg,
      verifiedAt: new Date().toISOString(),
      audit: {
        donorID: donation.donorID,
        campaignID: donation.campaignID,
        amount: donation.amount,
        txHash: donation.txHash,
        beneficiaryID: donation.beneficiaryID,
        distributionProof: donation.distributionProof,
        stateHistory: donation.history,
        transactionCount: relatedTx.length,
        transactions: relatedTx
      }
    };
  }

  /**
   * Refunds a donation that has not yet been allocated/distributed.
   * Access: Org1 only.
   * State transition: PLEDGED | RECEIVED -> REFUNDED.
   * @param {string} donationID
   * @param {string} refundReason - Mandatory reason for the refund.
   * @param {string} callerOrg    - Must be 'Org1'.
   * @returns {Object} The updated donation record.
   * @throws {Error} If access is denied, a required field is missing, the
   *                 donation does not exist, or it is not PLEDGED/RECEIVED.
   * @access Org1
   */
  refundDonation(donationID, refundReason, callerOrg) {
    this._validateAccess('refundDonation', callerOrg);
    this._requireFields({ donationID, refundReason });

    const ledger = this._readLedger();
    const donation = ledger.worldState.donations[donationID];

    if (!donation) {
      throw new Error(`Donation "${donationID}" not found.`);
    }
    if (donation.status !== STATES.PLEDGED && donation.status !== STATES.RECEIVED) {
      throw new Error(
        `Invalid state transition: cannot refund a donation in state "${donation.status}". ` +
        `Only "${STATES.PLEDGED}" or "${STATES.RECEIVED}" donations may be refunded.`
      );
    }

    const now = new Date().toISOString();
    donation.status = STATES.REFUNDED;
    donation.refundReason = refundReason;
    donation.updatedAt = now;
    donation.history.push({ status: STATES.REFUNDED, at: now, by: callerOrg, reason: refundReason });

    const tx = this._logTransaction(ledger, 'REFUND_DONATION', donationID, {
      refundReason,
      status: STATES.REFUNDED
    }, callerOrg);

    this._writeLedger(ledger);
    return { ...donation, _tx: tx };
  }

  /**
   * Returns the entire world state (all donations).
   * Access: Org1 and Org2.
   * @param {string} callerOrg
   * @returns {Array<Object>} Array of all donation records.
   * @throws {Error} If access is denied.
   * @access Org1, Org2
   */
  getAllDonations(callerOrg) {
    this._validateAccess('getAllDonations', callerOrg);
    const ledger = this._readLedger();
    return Object.values(ledger.worldState.donations);
  }

  /**
   * Returns the full immutable transaction log.
   * Access: Org1 and Org2.
   * @param {string} callerOrg
   * @returns {Array<Object>} Array of all transaction records.
   * @throws {Error} If access is denied.
   * @access Org1, Org2
   */
  getTransactionHistory(callerOrg) {
    this._validateAccess('getTransactionHistory', callerOrg);
    const ledger = this._readLedger();
    return ledger.transactions;
  }

  /**
   * Returns the raw, complete ledger object (world state + transactions).
   * Helper for the /api/ledger/raw endpoint. Not access-restricted by the map
   * because it is read-only debug/inspection output.
   * @returns {Object} The full ledger.
   */
  getRawLedger() {
    return this._readLedger();
  }
}

module.exports = { DonationContract, ACCESS_RULES, STATES };
