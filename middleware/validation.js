const { listingSchema, reviewSchema , bookingSchema } = require("../utils/schema.js");
const ExpressError = require("../utils/ExpressError.js");
const {destroyCloudinaryAsset} = require("../utils/cloudinaryCleanup.js");

module.exports.validateListing = async (req, res, next) => {
  let { error } = listingSchema.validate(req.body);
  if (error) {
    await destroyCloudinaryAsset(req.file?.filename);
    const errMsg = error.details.map((el) => el.message).join(",");
    return next (new ExpressError(400, errMsg));
  }
   next();
};

module.exports.validateReview = (req, res, next) => {
  let { error } = reviewSchema.validate(req.body);
  if (error) {
    let errMsg = error.details.map((el) => el.message).join(",");
    throw new ExpressError(400, errMsg);
  } else {
    next();
  }
};

module.exports.validateBooking = (req, res, next) => {
  let { error } = bookingSchema.validate(req.body);
  if (error) {
    let errMsg = error.details.map((el) => el.message).join(",");
    throw new ExpressError(400, errMsg);
  } else {
    next();
  }
}
