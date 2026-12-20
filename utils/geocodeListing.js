const FALLBACK_GEOMETRY = { type: "Point", coordinates: [0, 0] };

async function geocodeListing(req) {
  const location = req.body?.listing?.location;
  const country = req.body?.listing?.country;
  
  if (!location) {
    return { geometry: FALLBACK_GEOMETRY, geocoded: false };
  }

  // get coordinates
  try {
    const query = country ? `${location}, ${country}` : location;
    const response = await geocodingClient
      .forwardGeocode({
        query,
        limit: 1,
      })
      .send();

    if (response.body.features && response.body.features.length > 0) {
        return {
          geometry: response.body.features[0].geometry,
          geocoded: true,
        };
    }
  } catch (err) {
    console.error("Geocoding failed, using fallback geometry:", err.message);
    }
    
    return { geometry: FALLBACK_GEOMETRY, geocoded: false };
}

module.exports = { geocodeListing };