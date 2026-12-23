const mongoose = require("mongoose");
const Listing = require("../models/listing.js");
const ExpressError = require("../utils/ExpressError.js");
const { eq, and, desc, sql } = require("drizzle-orm");
const { db } = require("../db/index.js");
const { bookings, payments } = require("../db/schema.js");

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function calculateNights(checkInDate, checkOutDate) {
  const startUtc = Date.UTC(
    checkInDate.getUTCFullYear(),
    checkInDate.getUTCMonth(),
    checkInDate.getUTCDate(),
  );
  const endUtc = Date.UTC(
    checkOutDate.getUTCFullYear(),
    checkOutDate.getUTCMonth(),
    checkOutDate.getUTCDate(),
  );

  return Math.round((endUtc - startUtc) / MS_PER_DAY);
}

function getPgErrorCode(err) {
  return err?.code || err?.cause?.code || null;
}

function toIsoDateString(date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

async function bookingService({ id, userId, bookingData }) {
  try {
    const checkInDate = new Date(bookingData?.checkIn);
    const checkOutDate = new Date(bookingData?.checkOut);

    // check if checkIn < checkOut
    if (
      Number.isNaN(checkInDate.getTime()) ||
      Number.isNaN(checkOutDate.getTime()) ||
      checkOutDate < checkInDate
    ) {
      throw new ExpressError(
        400,
        "Please provide valid check-in and check-out dates.",
      );
    }

    const stayRange = `[${toIsoDateString(checkInDate)},${toIsoDateString(checkOutDate)}]`;

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      throw new ExpressError(400, "Invalid listing ID.");
    }

    const lisitingExists = await Listing.exists({ _id: id });

    if (!lisitingExists) {
      throw new ExpressError(404, "Listing not found.");
    }

    const listing = await Listing.findById(id).select("price").lean();
    if (!listing) {
      throw new ExpressError(404, "Listing not found.");
    }

    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const nights = calculateNights(checkInDate, checkOutDate);
    const numericNights = Number(nights);
    const numericPrice = Number(listing.price);

    if (!Number.isFinite(numericNights) || numericNights <= 0) {
      throw new Error("Nights must be greater than 0.");
    }

    const amountInPaise = Math.round(numericPrice * numericNights * 100);

    if (!Number.isFinite(amountInPaise) || amountInPaise < 100) {
      throw new Error("Order amount must be at least 100 paise.");
    }

    const result = await db.execute(sql`
      WITH new_booking AS (
        INSERT INTO bookings (listing_id, user_id, stay_range, status, expires_at)
        VALUES (${String(id)}, ${String(userId)}, ${stayRange}::daterange, 'pending_payment', NOW() + INTERVAL '10 minutes')
        RETURNING id, listing_id, user_id, stay_range, status, created_at, expires_at
      ),
      new_payment AS (
        INSERT INTO payments (amount, currency, booking_id)
        SELECT ${amountInPaise}, 'INR', id FROM new_booking
      )
      SELECT * FROM new_booking;
    `);

    const row = result.rows[0];
    const createdBooking = {
      id: row.id,
      listingId: row.listing_id,
      userId: row.user_id,
      stayRange: row.stay_range,
      status: row.status,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    };

    return { booking: createdBooking, amountInPaise };
  }
  catch (err) {
    const pgCode = getPgErrorCode(err);
    if (pgCode === "23P01" || pgCode === "40P01") {
      // another active booking is overlapping this listing and date range (exclusion or deadlock on GiST)
      const conflictError = new ExpressError(
        409,
        "Selected dates are already unavailable for this listing.",
      );
      throw conflictError;
    }
    throw err;
  }
}

module.exports = bookingService;