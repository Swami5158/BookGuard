const { eq, and, lt, inArray } = require("drizzle-orm");
const { bookings, payments } = require("../db/schema");

async function expireStaleBookings(db) {
    const now = new Date();

    const expiredBookings = await db
        .update(bookings)
        .set({ status: "expired" })
        .where(
            and(
                eq(bookings.status, "pending_payment"),
                lt(bookings.expiresAt, now)
            )
        )
        .returning({ id: bookings.id });
    
    if (expiredBookings.length === 0) {
        return 0;
    }

    const expiredIds = expiredBookings.map((b) => b.id);

    await db
        .update(payments)
        .set({ status: "failed" })
        .where(
            and(
                inArray(payments.bookingId, expiredIds),
                eq(payments.status, "created")
            )
    );
    
    return expiredIds;
}

module.exports = {expireStaleBookings};