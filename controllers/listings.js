const Listing = require("../models/listing");
const mbxGeocoding = require("@mapbox/mapbox-sdk/services/geocoding");
const wrapAsync = require("../utils/wrapAsync");
const mapToken = process.env.MAP_TOKEN;
const geocodingClient = mbxGeocoding({ accessToken: mapToken });
const { redisClient, safeDel } = require("../utils/redisClient");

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
  const start = Date.now();

  let cached = null;

  try {
    cached = await redisClient.get(cacheKey);
  } catch (err) {
    console.error("Redis GET failed, falling back to DB:", err.message);
  }

  if (cached) {
    console.log(`[CACHE HIT] ${Date.now() - start}ms`);

    return res.render("./listings/show.ejs", {
      listing: JSON.parse(cached),
    });
  }

  const listing = await Listing.findById(id)
    .populate({
      path: "reviews",
      populate: { path: "author" },
    })
    .populate("owner");

  console.log(`[CACHE MISS - DB query] ${Date.now() - start}ms`);

  if (!listing) {
    req.flash("error", "Listing you requested does not exist");
    return res.redirect("/listings");
  }

  try {
    await redisClient.set(cacheKey, JSON.stringify(listing), { EX: 60 });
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

  let listing = await Listing.findByIdAndUpdate(id, {
    ...req.body.listing,
  });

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
