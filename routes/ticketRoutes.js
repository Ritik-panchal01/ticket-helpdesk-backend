const express = require("express");
const router = express.Router();
const ticketController = require("../controllers/ticketController");
const { verifyToken, authorizeRoles } = require("../middleware/auth");

router.use(verifyToken);

router.post("/", ticketController.createTicket);
router.get("/", ticketController.getTickets);
router.get("/:id", ticketController.getTicketById);
router.patch(
  "/:id",
  authorizeRoles("admin", "staff"),
  ticketController.updateTicket,
);
router.put(
  "/:id",
  authorizeRoles("admin", "staff"),
  ticketController.updateTicket,
);

module.exports = router;
