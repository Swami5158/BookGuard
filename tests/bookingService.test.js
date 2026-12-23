require("dotenv/config");
const { describe, it, before, after, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { performance } = require("node:perf_hooks");
const mongoose = require("mongoose");
const { eq, inArray } = require("drizzle-orm");
const { db } = require("../db");
const { bookings: Booking, payments: Payment } = require("../db/schema");
const Listing = require("../models/listing.js");
const bookingService = require("../services/createNewBookings");

let testListingId;
let createdTempListing = false;
const TEST_USER_A = "test_user_a";
const TEST_USER_B = "test_user_b";
const NON_EXISTENT_OBJECT_ID = new mongoose.Types.ObjectId().toString();

async function assertRejectsWithStatus(promise, expectedStatus) {
  await assert.rejects(promise, (err) => {
    assert.equal(err?.statusCode, expectedStatus);
    return true;
  });
}

before(async () => {
  await mongoose.connect(process.env.ATLAS_DB_URL);

  const existing = await Listing.findOne().select("_id").lean();
  if (existing) {
    testListingId = String(existing._id);
  } else {
    const created = await Listing.create({
      title: "Concurrency Test Villa",
      price: 1500,
      location: "Pune",
      country: "India",
    });
    testListingId = String(created._id);
    createdTempListing = true;
  }

  const leftover = await db
    .select({ id: Booking.id })
    .from(Booking)
    .where(eq(Booking.listingId, testListingId));
  if (leftover.length > 0) {
    const ids = leftover.map((r) => r.id);
    await db.delete(Payment).where(inArray(Payment.bookingId, ids));
    await db.delete(Booking).where(inArray(Booking.id, ids));
  }
});

afterEach(async () => {
  const rows = await db
    .select({ id: Booking.id })
    .from(Booking)
    .where(eq(Booking.listingId, testListingId));
  if (rows.length > 0) {
    const ids = rows.map((r) => r.id);
    await db.delete(Payment).where(inArray(Payment.bookingId, ids));
    await db.delete(Booking).where(inArray(Booking.id, ids));
  }
});

after(async () => {
  if (createdTempListing && testListingId) {
    await Listing.findByIdAndDelete(testListingId);
  }
  await mongoose.disconnect();
  if (typeof db.$client?.end === "function") {
    await db.$client.end();
  }
});

describe("bookingService direct concurrency", () => {
  it("allows only one of two concurrent overlapping bookings", async () => {
    const reqA = bookingService({
      id: testListingId,
      userId: TEST_USER_A,
      bookingData: { checkIn: "2027-04-10", checkOut: "2027-04-12" },
    });

    const reqB = bookingService({
      id: testListingId,
      userId: TEST_USER_B,
      bookingData: { checkIn: "2027-04-12", checkOut: "2027-04-14" },
    });

    const [resA, resB] = await Promise.allSettled([reqA, reqB]);
    const outcomes = [resA.status, resB.status].sort();

    assert.deepEqual(outcomes, ["fulfilled", "rejected"]);

    const rejected = resA.status === "rejected" ? resA.reason : resB.reason;
    assert.equal(rejected.statusCode, 409);

    const rows = await db
      .select()
      .from(Booking)
      .where(eq(Booking.listingId, testListingId));
    assert.equal(rows.length, 1);
  });

  it("allows only 1 winner out of 25 concurrent overlapping bookings and records p95 latency", async () => {
    const N = 25;
    const latencies = [];

    const tasks = Array.from({ length: N }, (_, i) => {
      const start = performance.now();
      return bookingService({
        id: testListingId,
        userId: `bench_user_${i}`,
        bookingData: { checkIn: "2027-06-10", checkOut: "2027-06-13" },
      }).then(
        (val) => {
          latencies.push(performance.now() - start);
          return { status: "fulfilled", value: val };
        },
        (err) => {
          latencies.push(performance.now() - start);
          return { status: "rejected", reason: err };
        },
      );
    });

    const results = await Promise.all(tasks);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, N - 1);
    for (const r of rejected) {
      if (r.reason?.statusCode !== 409) {
        console.error("Unexpected rejection in concurrency test:", r.reason);
      }
      assert.equal(r.reason.statusCode, 409);
    }

    const sorted = [...latencies].sort((a, b) => a - b);
    const p95 = sorted[Math.ceil(0.95 * sorted.length) - 1];
    console.log(
      `[CONCURRENCY BENCH] N=${N} | wins=${fulfilled.length} | 409_rejections=${rejected.length} | p95=${p95.toFixed(1)}ms`,
    );

    const rows = await db
      .select()
      .from(Booking)
      .where(eq(Booking.listingId, testListingId));
    assert.equal(rows.length, 1);
  });

  it("allows two non-overlapping bookings on the same listing", async () => {
    const reqA = bookingService({
      id: testListingId,
      userId: TEST_USER_A,
      bookingData: { checkIn: "2027-04-10", checkOut: "2027-04-12" },
    });

    const reqB = bookingService({
      id: testListingId,
      userId: TEST_USER_B,
      bookingData: { checkIn: "2027-05-12", checkOut: "2027-05-14" },
    });

    const [resA, resB] = await Promise.allSettled([reqA, reqB]);
    const outcomes = [resA.status, resB.status].sort();

    assert.deepEqual(outcomes, ["fulfilled", "fulfilled"]);

    const rows = await db
      .select()
      .from(Booking)
      .where(eq(Booking.listingId, testListingId));
    assert.equal(rows.length, 2);
  });
});

describe("bookingService validation and missing-entity checks", () => {
  it("rejects invalid check-in or check-out dates with 400", async () => {
    await assertRejectsWithStatus(
      bookingService({
        id: testListingId,
        userId: TEST_USER_A,
        bookingData: { checkIn: "not-a-date", checkOut: "2027-04-12" },
      }),
      400,
    );

    await assertRejectsWithStatus(
      bookingService({
        id: testListingId,
        userId: TEST_USER_A,
        bookingData: { checkIn: "2027-04-10", checkOut: "invalid-date" },
      }),
      400,
    );
  });

  it("rejects reversed dates (checkOut < checkIn) with 400", async () => {
    await assertRejectsWithStatus(
      bookingService({
        id: testListingId,
        userId: TEST_USER_A,
        bookingData: { checkIn: "2027-04-15", checkOut: "2027-04-12" },
      }),
      400,
    );
  });

  it("rejects malformed listing IDs with 400", async () => {
    await assertRejectsWithStatus(
      bookingService({
        id: "invalid-object-id-123",
        userId: TEST_USER_A,
        bookingData: { checkIn: "2027-04-10", checkOut: "2027-04-12" },
      }),
      400,
    );
  });

  it("rejects non-existent valid listing IDs with 404", async () => {
    await assertRejectsWithStatus(
      bookingService({
        id: NON_EXISTENT_OBJECT_ID,
        userId: TEST_USER_A,
        bookingData: { checkIn: "2027-04-10", checkOut: "2027-04-12" },
      }),
      404,
    );
  });
});
