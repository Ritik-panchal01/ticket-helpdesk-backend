require("dotenv").config();
const app = require("./app");
const db = require("./db/db");

const PORT = process.env.PORT || 5000;

(async () => {
  try {
    await db.query("SELECT 1");
    console.log("PostgreSQL connection verified.");

    app.listen(PORT, () => {
      console.log(`Helpdesk API server running on port ${PORT}`);
    });
  } catch (err) {
    console.error("Failed to start server due to DB error:", err.message);
    process.exit(1);
  }
})();
