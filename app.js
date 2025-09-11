const express = require("express");
const app = express();
const http = require("http");
const socketio = require("socket.io");
const path = require("path");
const { v4: uuidv4 } = require("uuid");
const server = http.createServer(app);
const io = socketio(server);

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));  // Fix: explicitly set views directory
app.use(express.static(path.join(__dirname, "public")));
app.use(express.json());

// In-memory data stores for shipments and tracking sessions
const shipments = {};
const trackingSessions = {};

// Helper to create tracking link
const createTrackingLink = (req, sessionId) => {
  const protocol = req.protocol;
  const host = req.get('host');
  return `${protocol}://${host}/track/${sessionId}`;
};

// Serve main page
app.get("/", function (req, res) {
  res.render("index");
});

// Serve tracking page for users via tracking link
app.get("/track/:sessionId", function (req, res) {
  const sessionId = req.params.sessionId;
  if (trackingSessions[sessionId]) {
    res.render("track", { sessionId });
  } else {
    res.status(404).send("Tracking session not found");
  }
});

io.on("connection", function (socket) {
  console.log(`User connected: ${socket.id}`);

  // Driver sends location updates scoped to session
  socket.on("send-location", function (data) {
    const { sessionId, latitude, longitude } = data;
    console.log(
      `Location received from ${socket.id} for session ${sessionId}: ${latitude}, ${longitude}`
    );
    // Broadcast to clients subscribed to this session
    io.to(sessionId).emit("receive-location", { id: socket.id, latitude, longitude });
  });

  // Driver starts tracking timer for a session
  socket.on("start-timer", function (data) {
    const { sessionId } = data;
    if (trackingSessions[sessionId]) {
      trackingSessions[sessionId].timerStarted = true;
      io.to(sessionId).emit("timer-started", { sessionId });
      console.log(`Timer started for session ${sessionId}`);
    }
  });

  // Additional event to support simulation start if needed in future
  socket.on("start-simulation", function (data) {
    const { sessionId } = data;
    if (trackingSessions[sessionId]) {
      console.log(`Simulation started for session ${sessionId}`);
      // Currently simulation logic is handled client-side
    }
  });

  // Driver completes pickup, notify user with tracking link
  socket.on("pickup-completed", function (data) {
    const { sessionId } = data;
    if (trackingSessions[sessionId]) {
      trackingSessions[sessionId].pickupCompleted = true;
      const link = trackingSessions[sessionId].trackingLink;
      io.to(sessionId).emit("pickup-notification", { link });
      console.log(`Pickup completed for session ${sessionId}, notification sent`);
    }
  });

  // Join socket room for session to receive updates
  socket.on("join-session", function (data) {
    const { sessionId } = data;
    if (trackingSessions[sessionId]) {
      socket.join(sessionId);
      console.log(`Socket ${socket.id} joined session ${sessionId}`);
    }
  });

  socket.on("disconnect", function () {
    console.log(`User disconnected: ${socket.id}`);
    io.emit("user-disconnected", socket.id);
  });
});

// API to create new shipment and tracking session (simulate driver starting a shipment)
app.post("/api/create-shipment", (req, res) => {
  const shipmentId = uuidv4();
  const sessionId = uuidv4();
  shipments[shipmentId] = {
    id: shipmentId,
    sessionId,
    status: "created",
    createdAt: new Date(),
  };
  const trackingLink = createTrackingLink(req, sessionId);
  trackingSessions[sessionId] = {
    shipmentId,
    timerStarted: false,
    pickupCompleted: false,
    trackingLink
  };
  res.json({ shipmentId, sessionId, trackingLink });
});

server.listen(3000, () => {
  console.log("Server is running on port 3000");
});
