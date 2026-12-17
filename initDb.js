const fs = require("fs");
const path = require("path");
require("dotenv").config();
const db = require("./db/db");

const initDatabase = async () => {
  try {
    const schemaPath = path.join(__dirname, "db", "schema.sql");
    if (fs.existsSync(schemaPath)) {
      const schemaSql = fs.readFileSync(schemaPath, "utf8");
      await db.query(schemaSql);
    }

    const migratePath = path.join(__dirname, "db", "migrate.sql");
    if (fs.existsSync(migratePath)) {
      const migrateSql = fs.readFileSync(migratePath, "utf8");
      await db.query(migrateSql);
    }

    await db.query(`
      INSERT INTO ticket_assignment_tracker (id, last_staff_id)
      VALUES (1, NULL)
      ON CONFLICT (id) DO NOTHING
    `);

    console.log(
      "Database schema, migrations, and tracker initialized successfully.",
    );
  } catch (err) {
    console.error("Database initialization failed:", err);
    process.exitCode = 1;
  } finally {
    await db.pool.end();
  }
};

initDatabase();
