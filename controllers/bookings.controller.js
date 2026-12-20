const bookingService = require("../services/createNewBookings.js");
const { createRazorpayOrder } = require("../services/createRazorpayOrder.js");
const mongoose = require("mongoose");
const { db } = require("../db/index.js");
const { bookings, payments, bookingStatus } = require("../db/schema.js");
const { eq, and, desc } = require("drizzle-orm");
const verifyPaymentSignature = require("../services/verifyPaymentSignature.js");
const ExpressError = require("../utils/ExpressError.js");
const Listing = require("../models/listing.js");

module.exports.renderBookingForm = async (req, res) => {
  let { id } = req.params;
  const listing = await Listing.findById(id);

  res.render("./bookings/booking.ejs", {
    listing: listing,
  });
};

module.exports.confirmBooking = async (req, res) => {
  const { id } = req.params;
  let bookingResult;

  // Step 1: Create Booking in the bookings table and make a entry in payments table of bookingId
  try {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      throw new ExpressError(400, "Invalid listing ID.");
    }

    bookingResult = await bookingService({
      id,
      userId: req.user._id,
      bookingData: req.body.booking,
    });

    req.flash(
      "success",
      "Listing booked successfully. Payment is remaining !!",
    );
  } catch (e) {
    console.error("Booking failed:", e);
    const statusCode = e instanceof ExpressError ? e.statusCode : 500;
    const message =
      e instanceof ExpressError
        ? e.message
        : "Booking failed. Please try again.";

    return res.status(statusCode).json({ error: message });
  }

  // Step 2: Create razorpay order 
  const { booking, pricePerNight, nights } = bookingResult;

  try {
    const order = await createRazorpayOrder({
      nights,
      pricePerNight,
      receipt: `bkg_${booking.id}`,
    });

    await db
      .update(payments)
      .set({ razorpayOrderId: order.id })
      .where(eq(payments.bookingId, booking.id));

    return res.status(201).json({
      bookingId: booking.id,
      order_id: order.id,
      amount: order.amount,
      currency: order.currency,
      key_id: process.env.RAZORPAY_KEY_ID,
    });
  } catch (error) {
    console.error("Razorpay order creation / persistence failed:", error);
    return res.status(502).json({
      error:
        "Booking created in pending_payment, but payment order setup failed.",
      bookingId: booking.id,
    });
  }
};

exports.verifyPayment = async (req, res) => {
  try {
    const {
      bookingId,
      razorpay_payment_id,
      razorpay_order_id,
      razorpay_signature
    } = req.body;

    const numericBookingId = Number(bookingId);
    if (!Number.isInteger(numericBookingId) || numericBookingId <= 0) {
      throw new ExpressError(400, "Invalid booking ID.");
    }

    const isSignatureValid = verifyPaymentSignature({
      orderId: razorpay_order_id,
      razorpayPaymentId: razorpay_payment_id,
      razorpaySignature: razorpay_signature,
    });

    if (!isSignatureValid) {
      throw new ExpressError(400, "Invalid payment signature.");
    }

    return res.status(200).json({
      verified: true,
      redirectUrl: `/bookings/${numericBookingId}/processing`,
    });
  }
  catch (err) {
    console.error("Payment verification error:", err);
    const statusCode = err instanceof ExpressError ? err.statusCode : 500;
    const message =
      err instanceof ExpressError
        ? err.message
        : "Payment verification failed.";
    return res.status(statusCode).json({ verified: false, error: message });
  }
};


function parsePositiveInt(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// GET /bookings/:id/processing
exports.renderProcessing = async (req, res, next) => {
  try {
    const bookingId = parsePositiveInt(req.params.id);
    if (!bookingId) {
      throw new ExpressError(400, "Invalid booking ID.");
    }

    const [booking] = await db
      .select({
        id: bookings.id,
        status: bookings.status,
      })
      .from(bookings)
      .where(and(eq(bookings.id, bookingId), eq(bookings.userId, String(req.user._id))))
      .limit(1);

    if (!booking) {
      throw new ExpressError(404, "Booking not found.");
    }

    // Already confirmed? Skip the waiting screen.
    if (booking.status === "confirmed") {
      return res.redirect(`/bookings/${booking.id}`);
    }

    return res.render("bookings/processing", {
      bookingId: booking.id,
      initialStatus: booking.status,
    });

  } catch (err) {
    next(err);
  }
};


// GET /bookings/:id/status

exports.getBookingStatus = async (req, res, next) => {
  try {
    const bookingId = parsePositiveInt(req.params.id);
    if (!bookingId) {
      throw new ExpressError(400, "Invalid booking ID.");
    }

    const [booking] = await db
      .select({
        id: bookings.id,
        bookingStatus: bookings.status,
        expiresAt: bookings.expiresAt
      })
      .from(bookings)
      .where(and(eq(bookings.id, bookingId), eq(bookings.userId, String(req.user._id))))
      .limit(1);

    if (!booking) {
      return res.status(404).json({ error: "Booking not found." });
    }

    const [latestPayment] = await db
      .select({
        status: payments.status,
        razorpayOrderId: payments.razorpayOrderId,
        createdAt: payments.createdAt,
      })
      .from(payments)
      .where(eq(payments.bookingId, bookingId))
      .orderBy(desc(payments.id))
      .limit(1);

    const paymentStatus = latestPayment?.status ?? null;
    const terminal =
      booking.bookingStatus === "confirmed" ||
      paymentStatus === "refunded" ||
      paymentStatus === "failed";

    return res.status(200).json({
      bookingId: booking.id,
      bookingStatus: booking.bookingStatus,
      paymentStatus,
      expiresAt: booking.expiresAt,
      paymentCreatedAt: latestPayment?.createdAt ?? null,
      terminal,
    });
  } catch (err) {
    next(err);
  }
};

exports.showBooking = async (req, res, next) => {
  try {
    const bookingId = parsePositiveInt(req.params.id);
    if (!bookingId) {
      throw new ExpressError(400, "Invalid booking ID.");
    }

    const [booking] = await db
      .select()
      .from(bookings)
      .where(and(eq(bookings.id, bookingId), eq(bookings.userId, String(req.user._id))))
      .limit(1);

    if (!booking) {
      throw new ExpressError(404, "Booking not found.");
    }

    const [latestPayment] = await db
      .select()
      .from(payments)
      .where(eq(payments.bookingId, booking.id))
      .orderBy(desc(payments.id))
      .limit(1);

    return res.render("bookings/show", {
      booking,
      payment: latestPayment ?? null,
    });
  } catch (err) {
    next(err);
  }
};