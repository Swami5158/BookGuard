if (process.env.NODE_ENV != "production") {
  require("dotenv").config();
}

const express = require("express");
const app = express();
const mongoose = require("mongoose");
const path = require("path");
const methodOverride = require("method-override");
const ejsMate = require("ejs-mate");
const ExpressError = require("./utils/ExpressError.js");
const session = require("express-session");
const { MongoStore } = require("connect-mongo");
const flash = require("connect-flash");
const passport = require("passport");
const LocalStrategy = require("passport-local");
const User = require("./models/user.js");
const createUserRouter = require("./routes/user.js")
// const helmet = require('helmet');
const mongoSanitize = require("express-mongo-sanitize");
// const hpp = require('hpp');
// const cors = require('cors');
const Listing = require('./models/listing.js');
const Booking = require('./models/booking.js');
const Review = require('./models/review.js');
// const User = require('./models/user.js');
const { db } = require("./db"); // your initialized Drizzle db instance
const { expireStaleBookings } = require("./services/bookingExpiryService");
const webhookRouter = require("./routes/webhooks");

const dbUrl = process.env.ATLAS_DB_URL;
const { sanitizeRequest } = require("./middleware/sanitization.js");
const { connectRedis } = require("./utils/redisClient.js");
const { createRateLimiters } = require("./middleware/rateLimiter");
let limiterLogin = null;
let limiterSignup = null;

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.set("trust proxy", 1); // because its deployed on render , so the express gets same IP for each request send by render, by doing this we get the actual IP
app.use(express.urlencoded({ extended: true }));
app.use(methodOverride("_method"));
app.engine("ejs", ejsMate);

// Mount BEFORE app.use(express.json()) so req.body remains a raw Buffer
app.use("/webhooks", webhookRouter);

app.use(express.json());
app.use(express.static(path.join(__dirname, "/public")));
// app.use(
//   helmet({
//     contentSecurityPolicy: {
//       directives: {
//         defaultSrc: ["'self'"],
//         scriptSrc: [
//           "'self'",
//           "'unsafe-inline'",
//           "https://cdn.jsdelivr.net",
//           "https://api.mapbox.com",
//           "https://checkout.razorpay.com",
//         ],
//         frameSrc: [
//           "'self'",
//           "https://api.razorpay.com",
//           "https://checkout.razorpay.com",
//         ],
//         connectSrc: [
//           "'self'",
//           "https://api.mapbox.com",
//           "https://events.mapbox.com",
//           "https://api.razorpay.com",
//           "https://lumberjack.razorpay.com",
//         ],
//         imgSrc: [
//           "'self'",
//           "data:",
//           "blob:",
//           "https://res.cloudinary.com",
//           "https://images.unsplash.com",
//           "https://api.mapbox.com",
//           "https://*.razorpay.com",
//         ],
//         styleSrc: [
//           "'self'",
//           "'unsafe-inline'",
//           "https://cdn.jsdelivr.net",
//           "https://cdnjs.cloudflare.com",
//           "https://fonts.googleapis.com",
//           "https://api.mapbox.com",
//         ],
//         fontSrc: [
//           "'self'",
//           "https://cdnjs.cloudflare.com",
//           "https://fonts.gstatic.com",
//         ],
//         workerSrc: ["'self'", "blob:"],
//       },
//     },
//   }),
// );

app.use((req, res, next) => {
  if (req.body) mongoSanitize.sanitize(req.body);
  if (req.params) mongoSanitize.sanitize(req.params);
  if (req.headers) mongoSanitize.sanitize(req.headers);
  if (req.query) {
    // Mutate keys inside req.query in-place without reassigning req.query itself
    for (const key of Object.keys(req.query)) {
      const sanitized = mongoSanitize.sanitize({ [key]: req.query[key] });
      delete req.query[key];
      Object.assign(req.query, sanitized);
    }
  }
  next();
});

// app.use(hpp());

// app.use(cors({
//   origin: process.env.CLIENT_URL || "http://localhost:8080",
//   credentials: true,
//   methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS'],
//   allowedHeaders: ["Content-Type","Authorization","X-Requested-With","device-remember-token","Access-Control-Allow-Origin","Origin","Accept"],
// }));

// Sanitize req.body, req.params, and req.query before routes & controllers
// app.use(sanitizeRequest);

const store = MongoStore.create({
  mongoUrl: dbUrl,
  crypto: {
    secret: process.env.SECRET,
  },
  touchAfter: 24 * 3600,
});

store.on("error", (err) => {
  console.log("ERROR in MONGO SESSION STORE", err);
});

const sessionOptions = {
  store,
  secret: process.env.SECRET,
  resave: false,
  saveUninitialized: true,
  cookie: {
    expires: Date.now() + 1000 * 60 * 60 * 24 * 7,
    maxAge: 1000 * 60 * 60 * 24 * 7,
    httpOnly: true,
  },
};

async function startServer() {
  try {
    await mongoose
      .connect(dbUrl, {
        autoIndex: process.env.NODE_ENV !== "production",
      })
      // .then(async () => {
      //   console.log("Connected to DB");

      //   // Temporarily force sync and log any errors:
      //   await Listing.syncIndexes();
      //   await Booking.syncIndexes();
      //   await Review.syncIndexes();
      //   await User.syncIndexes();
      //   console.log("All indexes synced!");
      // })
      // .catch((err) => {
      //   console.error("DB or Index Error:", err);
      // });
    console.log("Connected to DB");
  } catch (err) {
    console.error("DB connection failed:", err);
    process.exit(1);
  } 

  try {
    await connectRedis();
    ({ limiterLogin, limiterSignup } = createRateLimiters());
  }
  catch (e) {
    console.error("Redis Connection failed..")
  }

  // use before accessing routes
  app.use(session(sessionOptions));
  app.use(flash());

  app.use(passport.initialize());
  app.use(passport.session());
  passport.use(new LocalStrategy(User.authenticate()));

  passport.serializeUser(User.serializeUser());
  passport.deserializeUser(User.deserializeUser());

  app.use((req, res, next) => {
    res.locals.success = req.flash("success");
    res.locals.error = req.flash("error");
    res.locals.currUser = req.user;
    next();
  });

  // require routes after the redis is connected
  const listingRouter = require("./routes/listing.js");
  const reviewRouter = require("./routes/review.js");
  const userRouter = createUserRouter({ limiterLogin, limiterSignup });
  const bookingRouter = require("./routes/bookings.routes.js");

  // Accessing routes files
  app.use("/listings", listingRouter);
  app.use("/listings/:id/reviews", reviewRouter);
  app.use("/bookings", bookingRouter);
  app.use("/", userRouter);

  app.use((req, res, next) => {
    next(new ExpressError(404, "Page not Found"));
  });

app.use((err, req, res, next) => {
  const statusCode = err.statusCode || 500;
  if (!err.message) {
    err.message = "Something went wrong";
  }
  console.error(err);
  res.status(statusCode).render("error.ejs", { err });
});

  app.listen(8080, () => {
    console.log("server is listening to port 8080");
  });

  runBookingExpiryCheck();
  const expiryInterval = setInterval(runBookingExpiryCheck, 60 * 1000);

}

app.get("/", (req, res) => {
  res.redirect("/listings");
});

startServer();

let isExpiring = false;

async function runBookingExpiryCheck() {
  if (isExpiring) return;
  isExpiring = true;

  try {
    const expiredCount = await expireStaleBookings(db);
    if (expiredCount > 0) {
      console.log(`Expired ${expiredCount} stale booking(s)`);
    }
  }
  catch (err) {
    console.error("Failed to expire stale bookings:", err);
  }
  finally {
    isExpiring = false;
  }
};