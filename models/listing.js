const mongoose = require("mongoose");
const Schema = mongoose.Schema;
const Review = require("./review.js");
const User = require("./user.js");
const { boolean } = require("joi");

const listingSchema = new Schema({
  title: {
    type: String,
    required: true,
  },
  description: String,
  image: {
    url: String,
    filename: String,
  },
  price: Number,
  location: String,
  country: String,
  reviews: [
    {
      type: Schema.Types.ObjectId,
      ref: "Review",
    },
  ],
  owner: {
    type: Schema.Types.ObjectId,
    ref: "User",
  },
  geometry: {
    type: {
      type: String, // Don't do `{ location: { type: String } }`
      enum: ["Point"], // 'location.type' must be 'Point'
      required: true,
    },
    coordinates: {
      type: [Number],
      required: true,
    },
  },
  category: {
    type: String,
    enum: [
      "Rooms",
      "Iconic Cities",
      "Mountains",
      "Castles",
      "Arctic",
      "Camping",
      "Farms",
      "Domes",
      "Boats",
    ],
  }
});

// Middleware addded for deleting all the reviews associated with a listing (which has been deleted, and as soon as it is deleted this middleware gets triggered)
listingSchema.post("findOneAndDelete", async (listing) => {
  if (listing) await Review.deleteMany({ _id: { $in: listing.reviews } });
});

listingSchema.index({ category: 1, price: 1 }); // Supports price sorting/filtering: Listing.find({ category }).sort({ price: 1 })
listingSchema.index({ owner: 1 });  // for my listings page
listingSchema.index({ geometry: "2dsphere" }); // Geospatial index for map view / "listings near me" ($near, $geoWithin):
listingSchema.index({ category: 1, _id: -1 });// Supports default pagination: Listing.find({ category }).sort({ _id: -1 })


const Listing = mongoose.model("Listing", listingSchema);
module.exports = Listing;
