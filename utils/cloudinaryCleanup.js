const { cloudinary } = require("../cloudConfig.js"); 

async function destroyCloudinaryAsset(filename) {
  if (!filename) return;
  try {
    await cloudinary.uploader.destroy(filename);
  } catch (err) {
    console.error("Failed to remove Cloudinary image:", err.message);
  }
}

module.exports = { destroyCloudinaryAsset };
