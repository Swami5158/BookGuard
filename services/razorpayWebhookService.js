const { eq, and, or, gt, ne, sql } = require("drizzle-orm");
const { db } = require("../db");
const { bookings, payments } = require("../db/schema");

const Razorpay = require("razorpay");
const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

async function handlePaymentCaptured(paymentEntity, { razorpayClient = razorpay } = {}) {
  const razorpayOrderId = paymentEntity.order_id;
  const razorpayPaymentId = paymentEntity.id;

  if (!razorpayOrderId) {
    console.warn("payment.captured missing order_id:", razorpayPaymentId);
    return;
  }

  let refundDetails = null;

  await db.transaction(async (tx) => {
    // 1. Find payment by order ID and lock the row to avoid concurrent webhook/verify races
    const [payment] = await tx
      .select()
      .from(payments)
      .where(eq(payments.razorpayOrderId, razorpayOrderId))
      .for("update");

    if (!payment) {
      console.warn("No payment record found for order:", razorpayOrderId);
      return;
    }

    // Idempotency: already captured or refunded
    if (payment.status === "captured" || payment.status === "refunded") {
      return;
    }

    if (
      paymentEntity.amount !== payment.amount ||
      paymentEntity.currency !== payment.currency
    ) {
      console.error(
        `Payment mismatch for order ${razorpayOrderId}: expected ${payment.amount} ${payment.currency}, got ${paymentEntity.amount} ${paymentEntity.currency}`,
      );

      await tx
        .update(payments)
        .set({
          status: "failed",
          razorpayPaymentId,
        })
        .where(eq(payments.id, payment.id));

      return;
    }

    // 2. Mark payment as captured
    await tx
      .update(payments)
      .set({
        status: "captured",
        razorpayPaymentId,
      })
      .where(eq(payments.id, payment.id));

    // 3. Lock and inspect the associated booking
    const [booking] = await tx
      .select()
      .from(bookings)
      .where(eq(bookings.id, payment.bookingId))
      .for("update");

    if (!booking) {
      console.warn("No booking found for payment:", payment.id);
      return;
    }

    if (booking.status === "confirmed") {
      return;
    }

    if (booking.status === "pending_payment") {
      await tx
        .update(bookings)
        .set({ status: "confirmed" })
        .where(eq(bookings.id, booking.id));
      return;
    }

    // 4. Late payment after expiry: check if another active booking overlaps stayRange
    if (booking.status === "expired") {
      const now = new Date();

      const conflicts = await tx
        .select({ id: bookings.id })
        .from(bookings)
        .where(
          and(
            eq(bookings.listingId, booking.listingId),
            ne(bookings.id, booking.id),
            // PostgreSQL range overlap operator: &&
            sql`${bookings.stayRange} && ${booking.stayRange}::daterange`,
            or(
              eq(bookings.status, "confirmed"), // users who have successfully booked the listing
              and(
                // user has not done payment yet and hasnt expired yet
                eq(bookings.status, "pending_payment"),
                gt(bookings.expiresAt, now),
              ),
            ),
          ),
        )
        .limit(1);

      if (conflicts.length === 0) {
        // Dates are still free - confirm the booking
        await tx
          .update(bookings)
          .set({ status: "confirmed" })
          .where(eq(bookings.id, booking.id));
      } else {
        // Dates were taken by someone else - keep the status expired and refund
        console.warn(
          `Late payment captured for expired booking #${booking.id}, but dates overlap booking #${conflicts[0].id}`,
        );

        refundDetails = {
          paymentId: razorpayPaymentId,
          amount: paymentEntity.amount,
        };
      }
    }
  });

  // 5. Call Razorpay refund API OUTSIDE the DB transaction so DB state is already committed
  if (refundDetails) {
    try {
      await razorpayClient.payments.refund(refundDetails.paymentId, {
        amount: refundDetails.amount,
        notes: { reason: "Dates booked while payment was pending" },
      });
    } catch (refundErr) {
      console.error(
        `Automatic refund failed for payment ${refundDetails.paymentId}`, refundErr
      );
    }
  }
}

async function handlePaymentFailed(paymentEntity) {
  const razorpayOrderId = paymentEntity.order_id;
  const razorpayPaymentId = paymentEntity.id;

  if (!razorpayOrderId) return;

  await db.transaction(async (tx) => {
    const [payment] = await tx
      .select()
      .from(payments)
      .where(eq(payments.razorpayOrderId, razorpayOrderId))
      .for("update");

    if (!payment) return;

    // Do not overwrite a finalized payment
    if (payment.status === "captured" || payment.status === "refunded")
      return;

    // update the status in payment table to "failed"
    await tx
      .update(payments)
      .set({
        status: "failed",
        razorpayPaymentId,
      })
      .where(eq(payments.id, payment.id));
  });
}

async function handleRefundProcessed(refundEntity) {
  const razorpayPaymentId = refundEntity.payment_id;
  if (!razorpayPaymentId) return;

  await db.transaction(async (tx) => {
    const [payment] = await tx
      .select()
      .from(payments)
      .where(eq(payments.razorpayPaymentId, razorpayPaymentId))
      .for("update")

    if (!payment) return;

    if (payment.status === "refunded")
      return;

    await tx
      .update(payments)
      .set({ status: "refunded" })
      .where(eq(payments.id, payment.id))

  });
}

module.exports = {
  handlePaymentCaptured,
  handlePaymentFailed,
  handleRefundProcessed,
};