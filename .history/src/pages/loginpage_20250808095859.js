// src/pages/LoginPage.js
import { auth } from "../firebase";
import { signInWithEmailAndPassword } from "firebase/auth";
import { useNavigate } from "react-router-dom";
import { useState } from "react";
import './loginpage.css';

export default function LoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");

  const login = async () => {
    try {
      await signInWithEmailAndPassword(auth, email, pass);
      navigate("/select");
    } catch (error) {
      alert("Login failed");
    }
  };

  const bypass = () => {
    // Simulate login by storing a flag in localStorage
    localStorage.setItem("bypass", "true");
    navigate("/select");
  };

  return (
    <div className="container">
      <div className="header-login">NIHSS Stroke Assessment</div>
      <div className="kuy49">
        <input 
          className="kuy56" 
          type="email" 
          placeholder="Email" 
          onChange={e => setEmail(e.target.value)} 
        />
        <input 
          className="kuy56" 
          type="password" 
          placeholder="Password" 
          onChange={e => setPass(e.target.value)} 
        />
      
        <button 
        className="kuy-button"
        onClick={login}
        >
          Login
        </button>
        <button
          style={{ borderInlineStyle: "none" }}
         onClick={bypass}
          type="text"
          placeholder="No inline border"
        >
            Bypass Login
        </button>
      </div>
    </div>
  );
}
