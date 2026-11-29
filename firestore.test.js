const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const { test, before, after, beforeEach } = require("node:test");
const fs = require("node:fs");

let testEnv;
const PROJECT_ID = process.env.GCP_PROJECT || "demo-no-project";
const ARIF_UID = "uid_arif_admin";
const RAHIM_UID = "uid_rahim_member";
const KARIM_UID = "uid_karim_member";
const OUTSIDER_UID = "uid_outsider_999";

const [emulatorHost, emulatorPortStr] = (process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085").split(":");
const emulatorPort = parseInt(emulatorPortStr, 10);

function pastDate(offsetMs = 5000) {
  return new Date(Date.now() - offsetMs);
}

function futureDate(offsetMs = 60000) {
  return new Date(Date.now() + offsetMs);
}

function buildHousehold(overrides = {}) {
  const ts = pastDate(10000);
  return {
    name: "Dhaka Residence",
    currencyCode: "BDT",
    currencySymbol: "৳",
    inviteCode: "DHAKA2026",
    adminUids: [ARIF_UID],
    memberUids: [ARIF_UID, RAHIM_UID, KARIM_UID],
    createdByUid: ARIF_UID,
    createdAt: ts,
    updatedAt: ts,
    ...overrides,
  };
}

function buildMember(overrides = {}) {
  const ts = pastDate(10000);
  return {
    householdId: "house_1",
    memberUids: [ARIF_UID, RAHIM_UID, KARIM_UID],
    fullName: "Arif Rahman",
    email: "arif@example.com",
    role: "ADMIN",
    active: true,
    joiningDate: "2026-01-01",
    deactivatedDate: "",
    linkedUid: ARIF_UID,
    avatarColorIndex: 0,
    createdAt: ts,
    updatedAt: ts,
    ...overrides,
  };
}

function buildExpense(overrides = {}) {
  const ts = pastDate(8000);
  return {
    householdId: "house_1",
    memberUids: [ARIF_UID, RAHIM_UID, KARIM_UID],
    type: "EXPENSE",
    status: "ACTIVE",
    title: "Weekly Groceries",
    description: "Rice, fish, and vegetables",
    amountPaisa: 300000,
    effectiveDate: "2026-01-15",
    targetMemberId: "",
    targetMemberName: "",
    paidByMemberId: "mem_karim",
    paidByMemberName: "Karim Uddin",
    createdByUid: ARIF_UID,
    createdByMemberId: "mem_arif",
    createdByName: "Arif Rahman",
    eligibleMemberIds: ["mem_arif", "mem_rahim", "mem_karim"],
    sharesPaisa: { mem_arif: 100000, mem_rahim: 100000, mem_karim: 100000 },
    revisionCount: 0,
    lastRequestId: "",
    createdAt: ts,
    updatedAt: ts,
    ...overrides,
  };
}

function buildDeposit(overrides = {}) {
  const ts = pastDate(9000);
  return {
    householdId: "house_1",
    memberUids: [ARIF_UID, RAHIM_UID, KARIM_UID],
    type: "DEPOSIT",
    status: "ACTIVE",
    title: "Monthly Deposit",
    description: "January pool deposit",
    amountPaisa: 1000000,
    effectiveDate: "2026-01-02",
    targetMemberId: "mem_arif",
    targetMemberName: "Arif Rahman",
    paidByMemberId: "",
    paidByMemberName: "",
    createdByUid: ARIF_UID,
    createdByMemberId: "mem_arif",
    createdByName: "Arif Rahman",
    eligibleMemberIds: [],
    sharesPaisa: {},
    revisionCount: 0,
    lastRequestId: "",
    createdAt: ts,
    updatedAt: ts,
    ...overrides,
  };
}

function buildEditRequest(overrides = {}) {
  const ts = pastDate(4000);
  return {
    householdId: "house_1",
    memberUids: [ARIF_UID, RAHIM_UID, KARIM_UID],
    transactionId: "tx_exp_1",
    requestType: "EDIT",
    status: "PENDING",
    reason: "Receipt total was 3300 BDT instead of 3000 BDT",
    requesterUid: RAHIM_UID,
    requesterMemberId: "mem_rahim",
    requesterName: "Rahim Mia",
    originalCreatorUid: ARIF_UID,
    originalCreatorName: "Arif Rahman",
    originalTitle: "Weekly Groceries",
    originalAmountPaisa: 300000,
    originalEffectiveDate: "2026-01-15",
    originalPaidByMemberId: "mem_karim",
    originalPaidByMemberName: "Karim Uddin",
    originalDescription: "Rice, fish, and vegetables",
    originalType: "EXPENSE",
    proposedTitle: "Weekly Groceries (Corrected)",
    proposedAmountPaisa: 330000,
    proposedEffectiveDate: "2026-01-15",
    proposedPaidByMemberId: "mem_karim",
    proposedPaidByMemberName: "Karim Uddin",
    proposedDescription: "Updated per store receipt",
    approverUid: "",
    approverMemberId: "",
    approverName: "",
    decisionNote: "",
    decidedAtMillis: 0,
    createdAt: ts,
    updatedAt: ts,
    ...overrides,
  };
}

async function seedHouseholdBase() {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.collection("households").doc("house_1").set(buildHousehold());
    await db.collection("invites").doc("DHAKA2026").set({
      householdId: "house_1",
      householdName: "Dhaka Residence",
      createdByUid: ARIF_UID,
      active: true,
      createdAt: pastDate(10000),
      updatedAt: pastDate(10000),
    });
    await db.collection("households").doc("house_1").collection("members").doc("mem_arif").set(buildMember());
    await db.collection("households").doc("house_1").collection("members").doc("mem_rahim").set(
      buildMember({
        fullName: "Rahim Mia",
        email: "rahim@example.com",
        role: "MEMBER",
        linkedUid: RAHIM_UID,
        avatarColorIndex: 1,
      })
    );
    await db.collection("households").doc("house_1").collection("members").doc("mem_karim").set(
      buildMember({
        fullName: "Karim Uddin",
        email: "karim@example.com",
        role: "MEMBER",
        linkedUid: KARIM_UID,
        avatarColorIndex: 2,
      })
    );
  });
}

before(async () => {
  const rules = fs.readFileSync("./firestore.rules", "utf8");
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: emulatorHost,
      port: emulatorPort,
    },
  });
});

after(async () => {
  if (testEnv) await testEnv.cleanup();
});

beforeEach(async () => {
  if (testEnv) await testEnv.clearFirestore();
});

test("Unauthenticated users cannot read or write any collection", async () => {
  await seedHouseholdBase();
  const unauth = testEnv.unauthenticatedContext().firestore();
  await assertFails(unauth.collection("households").doc("house_1").get());
  await assertFails(unauth.collection("households").doc("house_1").collection("transactions").get());
  await assertFails(unauth.collection("userProfiles").doc(ARIF_UID).get());
  await assertFails(unauth.collection("invites").doc("DHAKA2026").get());
});

test("UserProfile enforces strict PII owner isolation and rejects ghost fields", async () => {
  const arifDb = testEnv.authenticatedContext(ARIF_UID).firestore();
  const rahimDb = testEnv.authenticatedContext(RAHIM_UID).firestore();
  const ts = pastDate(5000);

  await assertSucceeds(
    arifDb.collection("userProfiles").doc(ARIF_UID).set({
      userId: ARIF_UID,
      displayName: "Arif Rahman",
      email: "arif@example.com",
      activeHouseholdId: "house_1",
      householdIds: ["house_1"],
      createdAt: ts,
      updatedAt: ts,
    })
  );

  // Rahim cannot read or list Arif's private profile
  await assertFails(rahimDb.collection("userProfiles").doc(ARIF_UID).get());
  await assertFails(rahimDb.collection("userProfiles").get());

  // Shadow update with ghost field must fail
  await assertFails(
    arifDb.collection("userProfiles").doc(ARIF_UID).update({
      displayName: "Arif Updated",
      isSuperAdmin: true,
      updatedAt: pastDate(1000),
    })
  );

  // Valid partial update succeeds
  await assertSucceeds(
    arifDb.collection("userProfiles").doc(ARIF_UID).update({
      displayName: "Arif R.",
      updatedAt: pastDate(1000),
    })
  );
});

test("Atomic household creation batch succeeds for creator Admin", async () => {
  const arifDb = testEnv.authenticatedContext(ARIF_UID).firestore();
  const ts = pastDate(2000);
  const batch = arifDb.batch();
  batch.set(
    arifDb.collection("households").doc("house_new"),
    buildHousehold({
      adminUids: [ARIF_UID],
      memberUids: [ARIF_UID],
      inviteCode: "NEWHOUSE9",
      createdAt: ts,
      updatedAt: ts,
    })
  );
  batch.set(arifDb.collection("invites").doc("NEWHOUSE9"), {
    householdId: "house_new",
    householdName: "Dhaka Residence",
    createdByUid: ARIF_UID,
    active: true,
    createdAt: ts,
    updatedAt: ts,
  });
  batch.set(
    arifDb.collection("households").doc("house_new").collection("members").doc("mem_arif"),
    buildMember({
      householdId: "house_new",
      memberUids: [ARIF_UID],
      createdAt: ts,
      updatedAt: ts,
    })
  );
  await assertSucceeds(batch.commit());
});

test("TEST 14: Cross-household isolation blocks outsiders from reading or listing household data", async () => {
  await seedHouseholdBase();
  const outsiderDb = testEnv.authenticatedContext(OUTSIDER_UID).firestore();
  await assertFails(outsiderDb.collection("households").doc("house_1").get());
  await assertFails(
    outsiderDb.collection("households").doc("house_1").collection("members").doc("mem_arif").get()
  );
  await assertFails(
    outsiderDb.collection("households").doc("house_1").collection("transactions").get()
  );

  // Filtered member queries succeed for Rahim, fail if unfiltered
  const rahimDb = testEnv.authenticatedContext(RAHIM_UID).firestore();
  await assertSucceeds(
    rahimDb.collection("households").where("memberUids", "array-contains", RAHIM_UID).get()
  );
  await assertSucceeds(
    rahimDb
      .collection("households")
      .doc("house_1")
      .collection("members")
      .where("memberUids", "array-contains", RAHIM_UID)
      .get()
  );
  await assertFails(rahimDb.collection("households").get());
});

test("Admin-only DEPOSIT creation vs shared member EXPENSE creation", async () => {
  await seedHouseholdBase();
  const arifDb = testEnv.authenticatedContext(ARIF_UID).firestore();
  const rahimDb = testEnv.authenticatedContext(RAHIM_UID).firestore();

  // Admin can create DEPOSIT
  await assertSucceeds(
    arifDb.collection("households").doc("house_1").collection("transactions").doc("tx_dep_1").set(buildDeposit())
  );

  // Member CANNOT create DEPOSIT (balance tampering blocked!)
  await assertFails(
    rahimDb
      .collection("households")
      .doc("house_1")
      .collection("transactions")
      .doc("tx_dep_bad")
      .set(buildDeposit({ createdByUid: RAHIM_UID, createdByMemberId: "mem_rahim", createdByName: "Rahim Mia" }))
  );

  // Member CAN create shared EXPENSE with Paid By set to Karim
  await assertSucceeds(
    rahimDb
      .collection("households")
      .doc("house_1")
      .collection("transactions")
      .doc("tx_exp_rahim")
      .set(buildExpense({ createdByUid: RAHIM_UID, createdByMemberId: "mem_rahim", createdByName: "Rahim Mia" }))
  );

  // Future timestamp must fail
  await assertFails(
    rahimDb
      .collection("households")
      .doc("house_1")
      .collection("transactions")
      .doc("tx_future")
      .set(buildExpense({ createdByUid: RAHIM_UID, createdAt: futureDate(), updatedAt: futureDate() }))
  );
});

test("Member can update own name/email but CANNOT escalate role or change joiningDate", async () => {
  await seedHouseholdBase();
  const rahimDb = testEnv.authenticatedContext(RAHIM_UID).firestore();

  await assertSucceeds(
    rahimDb.collection("households").doc("house_1").collection("members").doc("mem_rahim").update({
      fullName: "Rahim Hasan",
      email: "rahim.hasan@example.com",
      updatedAt: pastDate(1000),
    })
  );

  // Role escalation must fail
  await assertFails(
    rahimDb.collection("households").doc("house_1").collection("members").doc("mem_rahim").update({
      role: "ADMIN",
      updatedAt: pastDate(1000),
    })
  );

  // Changing joiningDate must fail
  await assertFails(
    rahimDb.collection("households").doc("house_1").collection("members").doc("mem_rahim").update({
      joiningDate: "2026-06-01",
      updatedAt: pastDate(1000),
    })
  );
});

test("TESTS 9, 10, 11: Shared Edit/Delete approval blocks self-approval & creator-approval, allows peer member atomic execution, and locks terminal state", async () => {
  await seedHouseholdBase();
  const arifDb = testEnv.authenticatedContext(ARIF_UID).firestore();
  const rahimDb = testEnv.authenticatedContext(RAHIM_UID).firestore();
  const karimDb = testEnv.authenticatedContext(KARIM_UID).firestore();

  // Arif creates expense
  await assertSucceeds(
    arifDb.collection("households").doc("house_1").collection("transactions").doc("tx_exp_1").set(buildExpense())
  );

  // Rahim submits Edit Request
  await assertSucceeds(
    rahimDb
      .collection("households")
      .doc("house_1")
      .collection("transactionRequests")
      .doc("req_1")
      .set(buildEditRequest())
  );

  // TEST 10a: Rahim (requester) CANNOT approve his own request
  await assertFails(
    rahimDb.collection("households").doc("house_1").collection("transactionRequests").doc("req_1").update({
      status: "APPROVED",
      approverUid: RAHIM_UID,
      approverMemberId: "mem_rahim",
      approverName: "Rahim Mia",
      decisionNote: "Self approve attempt",
      decidedAtMillis: Date.now(),
      updatedAt: pastDate(500),
    })
  );

  // TEST 10b: Arif (original transaction creator & Admin) CANNOT approve request on his own transaction
  await assertFails(
    arifDb.collection("households").doc("house_1").collection("transactionRequests").doc("req_1").update({
      status: "APPROVED",
      approverUid: ARIF_UID,
      approverMemberId: "mem_arif",
      approverName: "Arif Rahman",
      decisionNote: "Creator approve attempt",
      decidedAtMillis: Date.now(),
      updatedAt: pastDate(500),
    })
  );

  // Direct transaction edit without approved request must fail
  await assertFails(
    karimDb.collection("households").doc("house_1").collection("transactions").doc("tx_exp_1").update({
      amountPaisa: 330000,
      revisionCount: 1,
      lastRequestId: "req_1",
      updatedAt: pastDate(500),
    })
  );

  // Silent delete of financial transaction must always fail
  await assertFails(
    arifDb.collection("households").doc("house_1").collection("transactions").doc("tx_exp_1").delete()
  );

  // TEST 9 & 11: Karim (peer household member, NOT Admin, NOT requester, NOT creator) atomically approves & updates transaction!
  const approveBatch = karimDb.batch();
  const reqRef = karimDb.collection("households").doc("house_1").collection("transactionRequests").doc("req_1");
  const txRef = karimDb.collection("households").doc("house_1").collection("transactions").doc("tx_exp_1");
  const now = pastDate(500);

  approveBatch.update(reqRef, {
    status: "APPROVED",
    approverUid: KARIM_UID,
    approverMemberId: "mem_karim",
    approverName: "Karim Uddin",
    decisionNote: "Verified receipt",
    decidedAtMillis: Date.now(),
    updatedAt: now,
  });

  approveBatch.update(txRef, {
    title: "Weekly Groceries (Corrected)",
    description: "Updated per store receipt",
    amountPaisa: 330000,
    effectiveDate: "2026-01-15",
    paidByMemberId: "mem_karim",
    paidByMemberName: "Karim Uddin",
    eligibleMemberIds: ["mem_arif", "mem_rahim", "mem_karim"],
    sharesPaisa: { mem_arif: 110000, mem_rahim: 110000, mem_karim: 110000 },
    status: "ACTIVE",
    revisionCount: 1,
    lastRequestId: "req_1",
    updatedAt: now,
  });

  await assertSucceeds(approveBatch.commit());

  // Terminal state lock: attempting a second decision on already-APPROVED request must fail
  await assertFails(
    karimDb.collection("households").doc("house_1").collection("transactionRequests").doc("req_1").update({
      status: "REJECTED",
      approverUid: KARIM_UID,
      approverMemberId: "mem_karim",
      approverName: "Karim Uddin",
      decisionNote: "Double action",
      decidedAtMillis: Date.now(),
      updatedAt: pastDate(100),
    })
  );
});
