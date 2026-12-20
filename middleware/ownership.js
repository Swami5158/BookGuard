const Listing = require("../models/listing.js");
const Review = require("../models/review.js");

module.exports.isOwner = async (req, res, next) => {
  const { id } = req.params;
  const listing = await Listing.findById(id);

  if (!listing.owner) {
    req.flash("error", "Listing's owner is not listed !!");
    return res.redirect(`/listings/${id}`);
  }

  if (!listing.owner.equals(res.locals.currUser._id)) {
    req.flash("error", "You are not the owner of this Listing.");
    return res.redirect(`/listings/${id}`);
  }

  next();
};

module.exports.isReviewAuthor = async (req, res, next) => {
  const { id, reviewId } = req.params;
  let review = await Review.findById(reviewId);

  if (!review.author) {
    req.flash("error", "Review's author is not listed !!");
    return res.redirect(`/listings/${id}`);
  }

  if (!review.author.equals(res.locals.currUser._id)) {
    req.flash("error", "You are not the author of this Review.");
    return res.redirect(`/listings/${id}`);
  }
  next();
};
