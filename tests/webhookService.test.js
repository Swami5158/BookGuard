require("dotenv/config");
const { describe, it, after, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { eq, inArray } = require("drizzle-orm");
const { db } = require("../db");
const { bookings, payments } = require("../db/schema");
const { handlePaymentCaptured } = require("../services/razorpayWebhookService");

const TEST_LISTING_ID = `webhook_test_listing_${Date.now()}`;

afterEach(async () => {
  const rows = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(eq(bookings.listingId, TEST_LISTING_ID));
  if (rows.length > 0) {
    const ids = rows.map((r) => r.id);
    await db.delete(payments).where(inArray(payments.bookingId, ids));
    await db.delete(bookings).where(inArray(bookings.id, ids));
  }
});

after(async () => {
  if (typeof db.$client?.end === "function") {
    await db.$client.end();
  }
});

describe("razorpayWebhookService idempotency & late-capture", () => {
  it("handles M=10 concurrent duplicate payment.captured webhooks idempotently", async () => {
    const M = 10;
    const orderId = `order_dup_${Date.now()}`;
    const paymentId = `pay_dup_${Date.now()}`;
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    const [booking] = await db
      .insert(bookings)
      .values({
        listingId: TEST_LISTING_ID,
        userId: "webhook_user_1",
        stayRange: "[2027-07-01,2027-07-03]",
        status: "pending_payment",
        expiresAt,
      })
      .returning();

    await db.insert(payments).values({
      bookingId: booking.id,
      razorpayOrderId: orderId,
      status: "created",
      amount: 300000,
      currency: "INR",
    });

    const refundCalls = [];
    const mockRazorpay = {
      payments: {
        refund: async (pid, opts) => {
          refundCalls.push({ pid, opts });
          return { id: "rfnd_mock" };
        },
      },
    };

    const payload = {
      id: paymentId,
      order_id: orderId,
      amount: 300000,
      currency: "INR",
    };

    await Promise.all(
      Array.from({ length: M }, () =>
        handlePaymentCaptured(payload, { razorpayClient: mockRazorpay }),
      ),
    );

    const [updatedBooking] = await db
      .select()
      .from(bookings)
      .where(eq(bookings.id, booking.id));
    const [updatedPayment] = await db
      .select()
      .from(payments)
      .where(eq(payments.bookingId, booking.id));

    assert.equal(updatedBooking.status, "confirmed");
    assert.equal(updatedPayment.status, "captured");
    assert.equal(updatedPayment.razorpayPaymentId, paymentId);
    assert.equal(refundCalls.length, 0);
    console.log(
      `[WEBHOOK IDEMPOTENCY] M=${M} concurrent deliveries -> booking=${updatedBooking.status}, payment=${updatedPayment.status}, refunds=${refundCalls.length}`,
    );
  });

  it("triggers automated refund when an expired booking receives a conflicting capture", async () => {
    const orderId = `order_late_${Date.now()}`;
    const paymentId = `pay_late_${Date.now()}`;
    const futureExpiry = new Date(Date.now() + 10 * 60 * 1000);
    const pastExpiry = new Date(Date.now() - 10 * 60 * 1000);

    // Booking A already confirmed for the same dates
    await db.insert(bookings).values({
      listingId: TEST_LISTING_ID,
      userId: "webhook_user_a",
      stayRange: "[2027-07-10,2027-07-12]",
      status: "confirmed",
      expiresAt: futureExpiry,
    });

    // Booking B expired for the same dates
    const [expiredBooking] = await db
      .insert(bookings)
      .values({
        listingId: TEST_LISTING_ID,
        userId: "webhook_user_b",
        stayRange: "[2027-07-10,2027-07-12]",
        status: "expired",
        expiresAt: pastExpiry,
      })
      .returning();

    await db.insert(payments).values({
      bookingId: expiredBooking.id,
      razorpayOrderId: orderId,
      status: "created",
      amount: 300000,
      currency: "INR",
    });

    const refundCalls = [];
    const mockRazorpay = {
      payments: {
        refund: async (pid, opts) => {
          refundCalls.push({ pid, opts });
          return { id: "rfnd_mock_late" };
        },
      },
    };

    await handlePaymentCaptured(
      {
        id: paymentId,
        order_id: orderId,
        amount: 300000,
        currency: "INR",
      },
      { razorpayClient: mockRazorpay },
    );

    const [afterBooking] = await db
      .select()
      .from(bookings)
      .where(eq(bookings.id, expiredBooking.id));
    const [afterPayment] = await db
      .select()
      .from(payments)
      .where(eq(payments.bookingId, expiredBooking.id));

    assert.equal(afterBooking.status, "expired");
    assert.equal(afterPayment.status, "captured");
    assert.equal(afterPayment.razorpayPaymentId, paymentId);
    assert.equal(refundCalls.length, 1);
    assert.equal(refundCalls[0].pid, paymentId);
    assert.equal(refundCalls[0].opts.amount, 300000);
    console.log(
      `[WEBHOOK LATE-CAPTURE] booking=${afterBooking.status}, payment=${afterPayment.status}, refunds_triggered=${refundCalls.length}`,
    );
  });
});
