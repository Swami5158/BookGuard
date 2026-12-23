const Listing = require("../models/listing.js");
const { getCache, setCache, invalidateByPattern } = require("../utils/redisCache.js");
const { safeDel } = require("../utils/redisClient.js");
const { destroyCloudinaryAsset } = require("../utils/cloudinaryCleanup.js")
const { geocodeListing } = require("../utils/geocodeListing.js");
const ExpressError = require('../utils/ExpressError.js');

// module.exports.index = async (req, res) => {
//   const { category } = req.query;
//   const cacheKey = category ? `listings:category:${category}` : "listings:all";

//   let cached = null;
//   let cacheTimeMs = null;

//   try {
//     const t0 = performance.now();
//     cached = await redisClient.get(cacheKey);
//     const t1 = performance.now();
//     cacheTimeMs = t1 - t0;
//   } catch (err) {
//     console.error("Redis GET failed, falling back to DB:", err.message);
//   }

//   if (cached) {
//     if (cacheTimeMs !== null) {
//       console.log(
//         `[HIT] (${cacheKey}) Redis GET: ${cacheTimeMs.toFixed(2)} ms`,
//       );
//     }
//     return res.render("./listings/index.ejs", {
//       allListings: JSON.parse(cached),
//     });
//   }

//   const dbStart = performance.now();
//   let allListings;
//   if (category) {
//     allListings = await Listing.find({ category: category });
//   } else {
//     allListings = await Listing.find({});
//   }
//   const dbEnd = performance.now();
//   const dbTimeMs = dbEnd - dbStart;

//   console.log(
//     `[MISS] (${cacheKey}) Redis GET: ${cacheTimeMs !== null ? cacheTimeMs.toFixed(2) : "N/A"} ms | MongoDB find: ${dbTimeMs.toFixed(2)} ms`,
//   );

//   try {
//     await redisClient.set(cacheKey, JSON.stringify(allListings), { EX: 60 });
//   } catch (err) {
//     console.error("Redis SET failed:", err.message);
//   }

//   res.render("./listings/index.ejs", { allListings });
// };
module.exports.index = async (req, res) => {
  const { category } = req.query;

  // Pagination
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const LIMIT = 10;
  const skip = (page - 1) * LIMIT;

  const filterPart = category ? `category:${category}` : "all";
  const cacheKey = `listings:${filterPart}:page:${page}`;
  // const cacheKey = category ? `listings:category:${category}` : "listings:all";

  // getCache
  let cachedData = await getCache(cacheKey);

  if (!cachedData) {
    const filter = category ? { category } : {};

    const [allListings, totalListings] = await Promise.all([
      Listing.find(filter)
        .sort({ _id: -1 })
        .skip(skip)
        .limit(LIMIT),
      Listing.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(totalListings / LIMIT) || 1;

    cachedData = {
      allListings,
      currentPage: page,
      totalPages,
      totalListings
    };

    await setCache(cacheKey, cachedData , 60);
  }

  res.render("./listings/index.ejs", {
    ...cachedData,
    category: category || "",
  });
};

module.exports.renderNewForm = (req, res) => {
  res.render("./listings/new.ejs");
};

module.exports.showListing = async (req, res) => {
  const { id } = req.params;
  const cacheKey = `listing:${id}`;

  // getCache
  const cache = await getCache(cacheKey);
  if (cache) {
    return res.render("./listings/show.ejs", {listing : cache} );
  }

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

  // setCache
  await setCache(cacheKey, listing, 60);

  res.render("./listings/show.ejs", { listing });
};

module.exports.createListing = async (req, res,next) => {
  if (!req.file) {
    return next(new ExpressError(400, "Listing image is required."));
  }

  let url = req.file.path;
  let filename = req.file.filename;

  // create and save lisiting
  try {
      const newListing = new Listing(req.body.listing);
      newListing.owner = req.user._id;
      newListing.image = { url, filename };
    
      const { geometry, geocoded } = await geocodeListing(req);
    
      newListing.geometry = geometry;

      const savedListing = await newListing.save();

      const invalidations = [invalidateByPattern("listings:all:page:*")];
      if (savedListing.category) {
        invalidations.push(
          invalidateByPattern(`listings:category:${savedListing.category}:page:*`),
        );
      }

      try {
        await Promise.all(invalidations);
      } catch (cacheErr) {
        console.error(
          "Cache invalidation failed after listing creation:",
          cacheErr.message,
        );
      }
    req.flash(
      "success",
      geocoded
      ? "New Listing Created!!"
      : "New Listing Created!! (Location coordinates could not be found automatically.)",
    );

    return res.redirect("/listings");
  }
  catch (dbErr) {
    console.error("Failed to save listing to database:", dbErr.message);
    await destroyCloudinaryAsset(filename);
    return next(dbErr);
  }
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
  const existingListing = await Listing.findById(id);

  if (!existingListing) {
    await destroyCloudinaryAsset(req.file?.filename);
    req.flash("error", "Listing not found.");
    return res.redirect("/listings");
  }

  const previousCategory = existingListing.category;
  const oldImageFilename = existingListing.image?.filename;
  const previousLocation = existingListing.location;
  const previousCountry = existingListing.country;

  existingListing.set(req.body.listing);

  if (req.file) {
    existingListing.image = {
      url: req.file.path,
      filename: req.file.filename,
    };
  }

  if (
    existingListing.location !== previousLocation ||
    existingListing.country !== previousCountry
  ) {
    existingListing.geometry = await geocodeListing(req);
  }

  try {
    await existingListing.save();
  }
  catch (dbErr) {
    if (req.file?.filename) {
      await destroyCloudinaryAsset(req.file.filename);
    }
    throw dbErr;
  }

  if (req.file && oldImageFilename && oldImageFilename !== req.file.filename) {
    await destroyCloudinaryAsset(oldImageFilename);
  }

  const invalidations = [
    safeDel([`listing:${id}`]),
    invalidateByPattern("listings:all:page:*"),
  ];
  if (previousCategory) {
    invalidations.push(
      invalidateByPattern(`listings:category:${previousCategory}:page:*`),
    );
  }
  if (
    existingListing.category &&
    existingListing.category !== previousCategory
  ) {
    invalidations.push(
      invalidateByPattern(`listings:category:${existingListing.category}:page:*`),
    );
  }

  await Promise.all(invalidations);

  req.flash("success", "Listing Updated");
  res.redirect(`/listings/${id}`);
};

module.exports.destroyListing = async (req, res) => {  
  let { id } = req.params;
  let deletedList = await Listing.findByIdAndDelete(id);

  if (!deletedList) {
    req.flash("error", "Listing not found.");
    return res.redirect("/listings");
  }

  if (deletedList.image?.filename) {
    await destroyCloudinaryAsset(deletedList.image.filename);
  }

  const invalidations = [
    safeDel([`listing:${id}`]),
    invalidateByPattern("listings:all:page:*"),
  ];
  if (deletedList && deletedList.category) {
    invalidations.push(
      invalidateByPattern(`listings:category:${deletedList.category}:page:*`),
    );
  }

  await Promise.all(invalidations);
  
  req.flash("success", "Listing Deleted!!");
  return res.redirect("/listings");
};

