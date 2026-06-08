const express = require("express");
const axios = require("axios");

const app = express();
app.use(express.json());

const FRUITYBLOX_URL = "https://fruityblox.com/stock";
const SERVER_ACTION_ID = "006c271707c04c87264b774db79fe37f12834a13be";
const IMAGE_BASE = "https://fruityblox.com";

const NORMAL_RESET_HOURS = 4;
const MIRAGE_RESET_HOURS = 2;
const AUTO_UPDATE_INTERVAL_MS = 10 * 1000;

const cache = {
  data: null,
  fetchedAt: null,
  error: null,
};

function formatTimer(hours) {
  const intervalMs = hours * 60 * 60 * 1000;
  const nowMs = Date.now();
  const remainingMs = intervalMs - (nowMs % intervalMs);
  const remainingS = Math.floor(remainingMs / 1000);
  const h = Math.floor(remainingS / 3600);
  const m = Math.floor((remainingS % 3600) / 60);
  const s = remainingS % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatFruits(fruits) {
  return fruits.map((f) => ({
    name: f.name,
    price_beli: f.price,
    price_robux: f.robuxPrice,
    type: f.type,
    image_url: IMAGE_BASE + (f.image || ""),
  }));
}

async function fetchStock() {
  const headers = {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    "Next-Action": SERVER_ACTION_ID,
    "Content-Type": "text/plain;charset=UTF-8",
    Accept: "text/x-component",
  };

  const response = await axios.post(FRUITYBLOX_URL, "[]", {
    headers,
    timeout: 15000,
  });

  const raw = response.data;
  const lines = typeof raw === "string" ? raw.split("\n") : [];

  let rawData = null;
  for (const line of lines) {
    const stripped = line.trim();
    const match = stripped.match(/^\d+:(\{.*\})$/);
    if (match) {
      try {
        const candidate = JSON.parse(match[1]);
        if (candidate.normal && candidate.mirage) {
          rawData = candidate;
          break;
        }
      } catch (_) {}
    }
  }

  if (!rawData) {
    throw new Error("Could not parse stock data from response");
  }

  return {
    normal_stock: formatFruits(rawData.normal || []),
    mirage_stock: formatFruits(rawData.mirage || []),
  };
}

async function refreshCache() {
  try {
    const data = await fetchStock();
    cache.data = data;
    cache.fetchedAt = Date.now();
    cache.error = null;
  } catch (err) {
    cache.error = err.message;
  }
}

function buildResponse() {
  if (!cache.data) {
    if (cache.error) {
      return [{ success: false, error: cache.error }, 500];
    }
    return [{ success: false, error: "Stock data not yet available" }, 503];
  }

  return [
    {
      success: true,
      provider: "FruityBlox",
      data: {
        normal_stock: cache.data.normal_stock,
        mirage_stock: cache.data.mirage_stock,
      },
      timers: {
        normal_reset_in: formatTimer(NORMAL_RESET_HOURS),
        mirage_reset_in: formatTimer(MIRAGE_RESET_HOURS),
      },
    },
    200,
  ];
}

app.get("/api/stock", (req, res) => {
  const [body, status] = buildResponse();
  res.status(status).json(body);
});

app.post("/api/stock/reset", async (req, res) => {
  await refreshCache();
  const [body, status] = buildResponse();
  if (status === 200) {
    body.message = "Stock cache reset and refreshed";
  }
  res.status(status).json(body);
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, "0.0.0.0", async () => {
  console.log(`Server running on port ${PORT}`);
  await refreshCache();
  setInterval(refreshCache, AUTO_UPDATE_INTERVAL_MS);
});
