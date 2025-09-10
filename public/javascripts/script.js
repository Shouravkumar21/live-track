
const socket = io();

let currentLocation = null;
let sessionId = null; // To be set when driver starts or user tracks

// Function to send location with sessionId
const sendLocation = (latitude, longitude) => {
  if (!sessionId) {
    console.warn("Session ID not set. Location not sent.");
    return;
  }
  socket.emit("send-location", { sessionId, latitude, longitude });
};

if (navigator.geolocation) {
  navigator.geolocation.watchPosition(
    (position) => {
      const { latitude, longitude } = position.coords;
      currentLocation = { latitude, longitude };
      console.log(`Sending location: ${latitude}, ${longitude}`);
      sendLocation(latitude, longitude);
    },
    (error) => {
      console.log(error);
    },
    {
      enableHighAccuracy: true,
      timeout: 5000,
      maximumAge: 0,
    }
  );
}

const map = L.map("map").setView([34.0522, -118.2437], 10); // Centered on Los Angeles

L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  attribution: "Realtime Freight Shipment Tracker",
}).addTo(map);

const markers = {};
const markerClusterGroup = L.markerClusterGroup();
map.addLayer(markerClusterGroup);

const addOffset = (latitude, longitude) => {
  const offset = 0.00001;
  const randomOffsetLat = (Math.random() - 0.5) * offset;
  const randomOffsetLng = (Math.random() - 0.5) * offset;
  return [latitude + randomOffsetLat, longitude + randomOffsetLng];
};

// Add pickup point markers on the map
const pickupMarkers = {};
const addressList = document.getElementById("address-list");
const addressItems = addressList.querySelectorAll("li");
const startPointSelect = document.getElementById("start-point");
const endPointSelect = document.getElementById("end-point");

// Create custom icons
const startIcon = L.icon({
  iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-green.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41]
});

const endIcon = L.icon({
  iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-red.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41]
});

const truckIcon = L.icon({
  iconUrl: 'https://img.icons8.com/color/48/delivery-truck.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
  iconSize: [32, 32],
  iconAnchor: [16, 32],
  popupAnchor: [0, -32],
  shadowSize: [41, 41]
});

addressItems.forEach((item) => {
  const lat = parseFloat(item.getAttribute("data-lat"));
  const lng = parseFloat(item.getAttribute("data-lng"));
  const address = item.textContent;
  const marker = L.marker([lat, lng]).addTo(map).bindPopup(address);
  pickupMarkers[address] = marker;

  // Add options to dropdowns
  const startOption = document.createElement("option");
  startOption.value = address;
  startOption.textContent = address;
  startPointSelect.appendChild(startOption);

  const endOption = document.createElement("option");
  endOption.value = address;
  endOption.textContent = address;
  endPointSelect.appendChild(endOption);
});

// Simulation variables
let simulationInterval = null;
let currentPosition = null;
let targetPosition = null;
let simulationSpeed = 60; // km/h
let simulationStep = 0;
let totalSteps = 0;

// Path tracking variables
let pathCoordinates = [];
let fullPathLine = null;
let currentAddress = "Getting location...";

// Function to calculate distance between two points (Haversine formula)
function calculateDistance(lat1, lng1, lat2, lng2) {
  const R = 6371; // Earth's radius in km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLng/2) * Math.sin(dLng/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
}

// Function to interpolate position
function interpolatePosition(startLat, startLng, endLat, endLng, fraction) {
  const lat = startLat + (endLat - startLat) * fraction;
  const lng = startLng + (endLng - startLng) * fraction;
  return { lat, lng };
}

// Function to get address from coordinates using Nominatim (OpenStreetMap)
async function getAddressFromCoordinates(lat, lng) {
  try {
    const response = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`);
    const data = await response.json();
    if (data && data.display_name) {
      return data.display_name;
    }
    return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  } catch (error) {
    console.error("Error getting address:", error);
    return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  }
}

// Function to start simulation
function startSimulation(startAddress, endAddress, speed) {
  if (!sessionId) {
    alert("Please enter or create a session ID first.");
    return;
  }

  // Handle one city location test option
  if (startAddress === "one-city-test" && endAddress === "one-city-test") {
    // Use a fixed city location for testing
    const cityLatLng = { lat: 34.0522, lng: -118.2437 }; // Los Angeles coordinates for example
    currentPosition = { lat: cityLatLng.lat, lng: cityLatLng.lng };
    targetPosition = { lat: cityLatLng.lat, lng: cityLatLng.lng };

    // Clear existing markers and paths
    if (markers.startPoint) map.removeLayer(markers.startPoint);
    if (markers.endPoint) map.removeLayer(markers.endPoint);
    if (markers.path) map.removeLayer(markers.path);

    // Add start and end markers with custom icons at the same city location
    markers.startPoint = L.marker([cityLatLng.lat, cityLatLng.lng], { icon: startIcon })
      .addTo(map)
      .bindPopup(`<b>START & END:</b><br>One City Location Test`);
    markers.endPoint = L.marker([cityLatLng.lat, cityLatLng.lng], { icon: endIcon })
      .addTo(map)
      .bindPopup(`<b>START & END:</b><br>One City Location Test`);

    // Draw red route line as a single point (circle)
    if (markers.path) map.removeLayer(markers.path);
    markers.path = L.circle([cityLatLng.lat, cityLatLng.lng], {
      color: 'red',
      radius: 50,
      weight: 4,
      opacity: 0.8
    }).addTo(map);

    // Fit map to show the city location
    map.setView([cityLatLng.lat, cityLatLng.lng], 13);

    // Setup simulation variables for one city test
    totalSteps = 10; // simulate 10 seconds of movement in place
    simulationStep = 0;

    if (simulationInterval) {
      clearInterval(simulationInterval);
    }

    simulationInterval = setInterval(async () => {
      simulationStep++;
      if (simulationStep > totalSteps) {
        clearInterval(simulationInterval);
        simulationInterval = null;
        alert("Simulation completed! Truck stayed at the city location.");
        return;
      }

      // Update truck marker position with truck icon at city location
      if (markers[sessionId]) {
        markers[sessionId].setLatLng([cityLatLng.lat, cityLatLng.lng]);
      } else {
        markers[sessionId] = L.marker([cityLatLng.lat, cityLatLng.lng], { icon: truckIcon })
          .addTo(map);
      }

      // Get address for current position and update popup
      const address = await getAddressFromCoordinates(cityLatLng.lat, cityLatLng.lng);
      currentAddress = address;
      markers[sessionId].bindPopup(`<b>TRUCK LOCATION</b><br>Speed: 0 km/h<br>Progress: 100%<br>Address: ${address}`).openPopup();

      // Send location update
      socket.emit("send-location", { sessionId, latitude: cityLatLng.lat, longitude: cityLatLng.lng });

      // No need to update map view for one-city test since truck stays in place
    }, 1000);

    return;
  }

  const startMarker = pickupMarkers[startAddress];
  const endMarker = pickupMarkers[endAddress];

  if (!startMarker || !endMarker) {
    alert("Invalid start or end point selected.");
    return;
  }

  const startLatLng = startMarker.getLatLng();
  const endLatLng = endMarker.getLatLng();

  currentPosition = { lat: startLatLng.lat, lng: startLatLng.lng };
  targetPosition = { lat: endLatLng.lat, lng: endLatLng.lng };

  // Clear existing markers and paths
  if (markers.startPoint) map.removeLayer(markers.startPoint);
  if (markers.endPoint) map.removeLayer(markers.endPoint);
  if (markers.path) map.removeLayer(markers.path);

  // Add start and end markers with custom icons
  markers.startPoint = L.marker([startLatLng.lat, startLatLng.lng], { icon: startIcon })
    .addTo(map)
    .bindPopup(`<b>START:</b><br>${startAddress}`);
  markers.endPoint = L.marker([endLatLng.lat, endLatLng.lng], { icon: endIcon })
    .addTo(map)
    .bindPopup(`<b>END:</b><br>${endAddress}`);

  // Draw green route line for city delivery (like Zomato/Swiggy)
  markers.path = L.polyline([[startLatLng.lat, startLatLng.lng], [endLatLng.lat, endLatLng.lng]], {
    color: 'green',
    weight: 5,
    opacity: 0.9,
    smoothFactor: 1
  }).addTo(map);

  // Fit map to show entire route
  const group = new L.featureGroup([markers.startPoint, markers.endPoint, markers.path]);
  map.fitBounds(group.getBounds().pad(0.1));

  const distance = calculateDistance(currentPosition.lat, currentPosition.lng, targetPosition.lat, targetPosition.lng);
  const timeHours = distance / speed;
  const timeSeconds = timeHours * 3600;
  totalSteps = Math.ceil(timeSeconds);
  simulationStep = 0;

  if (simulationInterval) {
    clearInterval(simulationInterval);
  }

  simulationInterval = setInterval(async () => {
    simulationStep++;
    const fraction = simulationStep / totalSteps;

    if (fraction >= 1) {
      clearInterval(simulationInterval);
      simulationInterval = null;
      alert("Simulation completed! Truck has reached " + endAddress);
      return;
    }

    const newPosition = interpolatePosition(
      currentPosition.lat, currentPosition.lng,
      targetPosition.lat, targetPosition.lng,
      fraction
    );

    // Update truck marker position with truck icon
    if (markers[sessionId]) {
      markers[sessionId].setLatLng([newPosition.lat, newPosition.lng]);
    } else {
      markers[sessionId] = L.marker([newPosition.lat, newPosition.lng], { icon: truckIcon })
        .addTo(map);
    }

    // Update map view to follow truck BEFORE popup update for smoother visual
    map.setView([newPosition.lat, newPosition.lng], map.getZoom());

    // Get address for current position and update popup
    const address = await getAddressFromCoordinates(newPosition.lat, newPosition.lng);
    currentAddress = address;
    markers[sessionId].bindPopup(`<b>TRUCK LOCATION</b><br>Speed: ${speed} km/h<br>Progress: ${Math.round(fraction * 100)}%<br>Address: ${address}`).openPopup();

    // Send location update
    socket.emit("send-location", { sessionId, latitude: newPosition.lat, longitude: newPosition.lng });

  }, 1000); // Update every second
}

const shipmentEvents = [
  { title: "Tracking link sent to carrier", time: "Created at Jul 3, 2:45 AM", type: "Carrier" },
  { title: "In Transit", time: "Jul 3, 2:58 AM", type: "Carrier" },
  { title: "Pickup 1", time: "Jul 3, 3:00 AM", location: "Progress Way, Woodburn, OR 97071, USA", type: "Carrier" },
  { title: "Arrived", time: "Jul 3, 3:00 AM", type: "Carrier" },
  { title: "Departed", time: "Jul 3, 3:10 AM", type: "Carrier" },
  { title: "Last-known Location", time: "Jul 3, 10:17 AM", location: "1500 N Verdugo Rd, Glendale, CA 91208, USA", type: "Carrier", highlight: true },
  { title: "Drop-off 1", location: "Andrita St, Los Angeles, CA 90065, USA", type: "Shipper" },
  { title: "Drop-off 2", location: "Abbot Kinney Blvd, Los Angeles, CA, USA", type: "Shipper" },
];

const updateTimeline = (events) => {
  const timeline = document.getElementById("timeline");
  timeline.innerHTML = "";
  events.forEach((event) => {
    const li = document.createElement("li");
    if (event.highlight) {
      li.style.background = "#e9f0ff";
      li.style.borderColor = "#0056b3";
    }
    li.innerHTML = `
      <div class="event-title">${event.title}</div>
      <div class="event-time">${event.time}</div>
      ${event.location ? `<div class="event-location">${event.location}</div>` : ""}
      <div class="event-type">${event.type}</div>
    `;
    timeline.appendChild(li);
  });
};

updateTimeline(shipmentEvents);

socket.on("receive-location", (data) => {
  const { id, latitude, longitude } = data;
  console.log(`Received location for ${id}: ${latitude}, ${longitude}`);
  map.setView([latitude, longitude], 10);
  const [newLat, newLng] = addOffset(latitude, longitude);
  if (markers[id]) {
    markers[id].setLatLng([newLat, newLng]);
  } else {
    markers[id] = L.marker([newLat, newLng], { icon: truckIcon }).addTo(markerClusterGroup);
  }
});

socket.on("user-disconnected", (id) => {
  console.log(`User disconnected: ${id}`);
  if (markers[id]) {
    markerClusterGroup.removeLayer(markers[id]);
    delete markers[id];
  }
});

document.getElementById("filter-carrier").addEventListener("change", (e) => {
  const filter = e.target.value;
  const filteredEvents = shipmentEvents.filter((event) => {
    if (filter === "all") return true;
    return event.type.toLowerCase() === filter;
  });
  updateTimeline(filteredEvents);
});

// Add option for 1 city location testing
const oneCityOption = document.createElement("option");
oneCityOption.value = "one-city-test";
oneCityOption.textContent = "One City Location Test";
startPointSelect.appendChild(oneCityOption);
endPointSelect.appendChild(oneCityOption.cloneNode(true));

// Driver controls
document.getElementById("create-shipment").addEventListener("click", async () => {
  try {
    const response = await fetch("/api/create-shipment", { method: "POST" });
    const data = await response.json();
    sessionId = data.sessionId;
    document.getElementById("session-id").value = sessionId;
    alert(`Shipment created! Tracking link: ${data.trackingLink}`);
  } catch (error) {
    console.error("Error creating shipment:", error);
  }
});

document.getElementById("session-id").addEventListener("input", (e) => {
  sessionId = e.target.value;
});

document.getElementById("start-timer").addEventListener("click", () => {
  if (!sessionId) {
    alert("Please enter or create a session ID first.");
    return;
  }

  const startPoint = document.getElementById("start-point").value;
  const endPoint = document.getElementById("end-point").value;
  // const speed = parseFloat(document.getElementById("speed").value);
  const speed = 60; // Fixed speed since speed input is disabled

  if (!startPoint || !endPoint) {
    alert("Please select both start and end points.");
    return;
  }

  // if (speed <= 0) {
  //   alert("Please enter a valid speed.");
  //   return;
  // }

  // Clear any existing simulation
  clearSimulation();

  socket.emit("start-timer", { sessionId });
  startSimulation(startPoint, endPoint, speed);
  alert("Simulation started! Truck will move from " + startPoint + " to " + endPoint + " at " + speed + " km/h.");
});

// Function to clear simulation markers and paths
function clearSimulation() {
  if (simulationInterval) {
    clearInterval(simulationInterval);
    simulationInterval = null;
  }

  // Remove simulation markers
  if (markers.startPoint) {
    map.removeLayer(markers.startPoint);
    delete markers.startPoint;
  }
  if (markers.endPoint) {
    map.removeLayer(markers.endPoint);
    delete markers.endPoint;
  }
  if (markers.path) {
    map.removeLayer(markers.path);
    delete markers.path;
  }
  if (markers[sessionId]) {
    map.removeLayer(markers[sessionId]);
    delete markers[sessionId];
  }


}

document.getElementById("complete-pickup").addEventListener("click", () => {
  if (!sessionId) {
    alert("Please enter or create a session ID first.");
    return;
  }
  socket.emit("pickup-completed", { sessionId });
  alert("Pickup completed! Notification sent to user.");
});

// Handle notifications
socket.on("pickup-notification", (data) => {
  const notifications = document.getElementById("notifications");
  const notificationText = document.getElementById("notification-text");
  notificationText.innerHTML = `Pickup completed. Track your shipment <a href="${data.link}" target="_blank">here</a>.`;
  notifications.style.display = "block";
});

socket.on("timer-started", () => {
  const notifications = document.getElementById("notifications");
  const notificationText = document.getElementById("notification-text");
  notificationText.textContent = "Timer started. Tracking live location...";
  notifications.style.display = "block";
});
