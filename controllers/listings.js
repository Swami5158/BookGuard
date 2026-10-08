const Listing = require("../models/listing");
const Booking = require("../models/booking");
const mbxGeocoding = require("@mapbox/mapbox-sdk/services/geocoding");
const wrapAsync = require("../utils/wrapAsync");
const mapToken = process.env.MAP_TOKEN;
const geocodingClient = mbxGeocoding({ accessToken: mapToken });
const { redisClient, safeDel } = require("../utils/redisClient");
const { findById } = require("../models/review");

module.exports.index = async (req, res) => {
  const { category } = req.query;
  const cacheKey = category ? `listings:category:${category}` : "listings:all";

  let cached = null;
  try {
    cached = await redisClient.get(cacheKey);
  } catch (err) {
    console.error("Redis GET failed, falling back to DB:", err.message);
  }

  if (cached) {
    return res.render("./listings/index.ejs", {
      allListings: JSON.parse(cached),
    });
  }

  let allListings;
  if (category) {
    allListings = await Listing.find({ category: category });
  } else {
    allListings = await Listing.find({});
  }

  try {
    await redisClient.set(cacheKey, JSON.stringify(allListings), { EX: 60 });
  } catch (err) {
    console.error("Redis SET failed:", err.message);
  }
  res.render("./listings/index.ejs", { allListings });
};

module.exports.renderNewForm = (req, res) => {
  res.render("./listings/new.ejs");
};

module.exports.showListing = async (req, res) => {
  const { id } = req.params;
  const cacheKey = `listing:${id}`;

  let cached = null;

  try {
    cached = await redisClient.get(cacheKey);
  } catch (err) {
    console.error("Redis GET failed, falling back to DB:", err.message);
  }

  // 1. Cache hit
  if (cached) {
    try {
      const listing = JSON.parse(cached);
      return res.render("./listings/show.ejs", { listing });
    } catch (err) {
      console.error(
        "Failed to parse cached JSON, falling back to DB:",
        err.message,
      );
    }
  }

  // 2 . Cache Miss , use databse
  const listing = await Listing.findById(id)
    .populate({
      path: "reviews",
      populate: { path: "author" },
    })
    .populate("owner");

  if (!listing) {
    req.flash("error", "Listing you requested does not exist");
    return res.redirect("/listings");
  }

  // 3. Save to Redis for subsequent requests , here we know that its not present in redis for sure
  try {
    const payload = JSON.stringify(listing);
    console.log(payload);
    await redisClient.set(cacheKey, payload, { EX: 60 });
    // await redisClient.set(cacheKey, JSON.stringify(listing), { EX: 60 });
  } catch (err) {
    console.error("Redis SET failed:", err.message);
  }

  res.render("./listings/show.ejs", { listing });
};

module.exports.createListing = async (req, res) => {
  let response = await geocodingClient
    .forwardGeocode({
      query: req.body.listing.location,
      limit: 1,
    })
    .send();

  console.log(response);

  let url = req.file.path;
  let filename = req.file.filename;
  const newListing = new Listing(req.body.listing);
  newListing.owner = req.user._id;
  newListing.image = { url, filename };
  newListing.geometry = response.body.features[0].geometry;

  let savedListing = await newListing.save();

  const keysToInvalidate = ["listings:all"];
  if (savedListing.category) {
    keysToInvalidate.push(`listings:category:${savedListing.category}`);
  }
  await safeDel(keysToInvalidate);

  req.flash("success", "New Listing Created!!");
  res.redirect("/listings");
};

module.exports.renderEditForm = async (req, res) => {
  const { id } = req.params;
  const listing = await Listing.findById(id);

  if (!listing) {
    req.flash("error", "Listing you requested for does not exist");
    return res.redirect("/listings");
  }

  let originalImageUrl = listing.image.url;
  originalImageUrl.replace("/upload", "/upload/w_250");
  res.render("./listings/edit.ejs", { listing, originalImageUrl });
};

module.exports.updateListing = async (req, res) => {
  const { id } = req.params;
  const oldListing = await Listing.findById(id);
  const oldCategory = oldListing.category;

  console.log(`Old category is : ${oldCategory}`);
  let listing = await Listing.findByIdAndUpdate(id, {
    ...req.body.listing,
  });

  console.log(`Updated listing category is : ${listing.category}`);

  if (typeof req.file !== "undefined") {
    let url = req.file.path;
    let filename = req.file.filename;
    listing.image = { url, filename };
    await listing.save();
  }

  const keysToInvalidate = [`listing:${id}`, "listings:all"];
  if (oldCategory) keysToInvalidate.push(`listings:category:${oldCategory}`);
  if (listing.category && listing.category !== oldCategory) {
    keysToInvalidate.push(`listings:category:${listing.category}`);
  }
  await safeDel(keysToInvalidate);

  req.flash("success", "Listing Updated");
  res.redirect(`/listings/${id}`);
};

module.exports.destroyListing = async (req, res) => {
  let { id } = req.params;
  let deletedList = await Listing.findByIdAndDelete(id);

  const keysToInvalidate = [`listing:${id}`, "listings:all"];
  if (deletedList && deletedList.category) {
    keysToInvalidate.push(`listings:category:${deletedList.category}`);
  }
  await safeDel(keysToInvalidate);

  console.log(deletedList);
  req.flash("success", "Listing Deleted!!");
  res.redirect("/listings");
};

module.exports.confirmBooking = async (req, res) => {
  let { id } = req.params;
  const listing = await Listing.findOneAndUpdate(
    { _id: id, bookingLock: false },
    { $set: { bookingLock: true } },
  );

  // if the lisiting which is not locked is available then try booking
  if (listing) {
    try {
      const bookings = await Booking.find({ listing: req.params.id });
      const bookedDates = bookings.map((booking) => ({
        checkIn: booking.checkIn,
        checkOut: booking.checkOut,
      }));

      let isBooked = false;

      for (let date of bookedDates) {
        let inTime = new Date(req.body.booking.checkIn);
        let outTime = new Date(req.body.booking.checkOut);

        // 1
        if (inTime < date.checkIn && outTime < date.checkIn) {
          continue;
        }

        // Case 2
        else if (inTime > date.checkOut && outTime > date.checkOut) {
          continue;
        }

        // case 3
        else {
          isBooked = true;
          break;
        }
      }

      if (isBooked) {
        req.flash("error", "The slot is already booked !!");
        return res.redirect("/listings");
      }

      const userId = req.user._id;
      const listingId = req.params.id;
      const newBooking = new Booking(req.body.booking);
      newBooking.user = userId;
      newBooking.listing = listingId;
      await newBooking.save();

      req.flash("success", "Listing booked successfully !!");
      res.redirect("/listings");
    } finally {
      // irrespctive of whether the booking is done or not , always remove the lock
      await Listing.findOneAndUpdate(
        { _id: id, bookingLock: true },
        { $set: { bookingLock: false } },
      );
    }
  }

  // if the listing is already locked , it returns NULL , so in that case tell the other user to wait
  else {
    req.flash("error", "Try after sometime !!");
    return res.redirect("/listings");
  }
};

module.exports.renderBookingForm = async (req, res) => {
  let { id } = req.params;
  const listing = await Listing.findById(id);
  const bookings = await Booking.find({ listing: id });
  const bookedDates = bookings.map((booking) => ({
    checkIn: booking.checkIn,
    checkOut: booking.checkOut,
  }));

  res.render("./listings/booking.ejs", {
    bookedDates: bookedDates,
    listing: listing,
  });
};
