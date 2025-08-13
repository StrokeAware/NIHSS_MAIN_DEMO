
// src/firebase.js
import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";
import { getAuth } from "firebase/auth"; // Add this import

const firebaseConfig = {
  apiKey: "AIzaSyCr0zVLalgiNV8ok70-FroIoknuq8wBj54",
  authDomain: "nihss-9aecd.firebaseapp.com",
  projectId: "nihss-9aecd",
  storageBucket: "nihss-9aecd.firebasestorage.app",
  messagingSenderId: "489176637575",
  appId: "1:489176637575:web:107528ecfe8dc1d6c3d822",
  measurementId: "G-ZQTPHFT01X"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize services
const db = getFirestore(app);
const auth = getAuth(app); // Initialize auth service

// Export the services you need
export { db, auth }; // Make sure to export auth