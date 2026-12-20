const express = require("express");
const router = express.Router();
const wrapAsync = require("../utils/wrapAsync.js");
const { isLoggedIn , isLoggedInApi} = require("../middleware/auth.js");
const bookingController = require("../controllers/bookings.controller.js");
const {
  validateBooking,
} = require("../middleware/validation.js");
  
router.post(
  "/verify-payment",
  isLoggedIn,
  wrapAsync(bookingController.verifyPayment),
);

// GET /bookings/:id/processing  (renders the EJS polling page)
router.get("/:id/processing", isLoggedIn, wrapAsync(bookingController.renderProcessing));

// GET /bookings/:id/status      (JSON endpoint the frontend polls)
router.get(
  "/:id/status",
  isLoggedInApi,
  wrapAsync(bookingController.getBookingStatus),
);

// GET /bookings/:id             (final confirmed booking details page)
router.get("/:id", isLoggedIn, wrapAsync(bookingController.showBooking));



module.exports = router;