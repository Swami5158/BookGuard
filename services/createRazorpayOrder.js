const Razorpay = require('razorpay');
require("dotenv").config();

function getRazorpayClient() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    throw new Error("RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be set.");
  }

  return new Razorpay({
    key_id: keyId,
    key_secret: keySecret,
  });
}

async function createRazorpayOrder({ amountInPaise, receipt }) {

  if (!Number.isFinite(amountInPaise) || amountInPaise < 100) {
    throw new Error("Order amount must be at least 100 paise.");
  }

  const razorpay = getRazorpayClient();

  return razorpay.orders.create({
    amount: amountInPaise,
    currency: "INR",
    receipt: receipt || `rcpt_${Date.now()}`,
  });
}


module.exports = { createRazorpayOrder };