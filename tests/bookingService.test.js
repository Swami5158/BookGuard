const { describe, it, before, after, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { eq } = require("drizzle-orm");
const { db } = require("../db");
const { bookings: Booking } = require("../db/schema");
const Listing = require("../models/listing.js");
const bookingService = require("../services/bookingService");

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
});

afterEach(async () => {
  await db.delete(Booking).where(eq(Booking.listingId, testListingId));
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
