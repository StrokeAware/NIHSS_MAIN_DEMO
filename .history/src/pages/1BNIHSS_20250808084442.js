import React, { useState, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { db } from "../firebase";
import { doc, updateDoc, Timestamp } from "firebase/firestore";

export default function NIHSS1B() {
  const location = useLocation();
  const navigate = useNavigate();
  const [listening, setListening] = useState(false);
  const [recognizedText, setRecognizedText] = useState("");
  const [isCorrect, setIsCorrect] = useState(null);
  const [score, setScore] = useState(0);
  const [completed, setCompleted] = useState(false);

  const { patient, assessment, rtpa } = location.state || {};
  const correctMonth = new Date().toLocaleString("en-US", { month: "long" }).toLowerCase();
  const correctAge = patient?.age?.toString() || "70";

  useEffect(() => {
    if (!patient || !assessment) {
      navigate("/select-patient");
      return;
    }

    speak("What is the month? What is your age?");
    
    return () => {
      speechSynthesis.cancel();
    };
  }, [patient, assessment, navigate]);

  const speak = (text) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-US";
    speechSynthesis.speak(utterance);
  };

  const handleStartListening = () => {
    const recognition = new window.webkitSpeechRecognition() || new window.SpeechRecognition();
    recognition.lang = "en-US";
    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onstart = () => {
      setListening(true);
      setRecognizedText("");
    };

    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript.toLowerCase();
      setRecognizedText(transcript);
      const isMonthCorrect = transcript.includes(correctMonth);
      const isAgeCorrect = transcript.includes(correctAge);
      const correct = isMonthCorrect && isAgeCorrect;
      setIsCorrect(correct);
      setScore(correct ? 0 : 2); // NIHSS scoring: 0=correct, 2=incorrect
      setListening(false);
    };

    recognition.onerror = (event) => {
      console.error("Speech recognition error", event.error);
      setListening(false);
    };

    recognition.onend = () => {
      setListening(false);
    };

    recognition.start();
  };

  const handleCompleteAssessment = async () => {
    try {
      // Update assessment record in Firestore
      const assessmentRef = doc(db, "medicalRecords", assessment.id);
      await updateDoc(assessmentRef, {
        score1B: score,
        status: "completed",
        completedAt: Timestamp.now()
      });

      // Update patient record
      const patientRef = doc(db, "patients", patient.id);
      await updateDoc(patientRef, {
        lastAssessment: Timestamp.now(),
        updatedAt: Timestamp.now()
      });

      setCompleted(true);
      speak("Assessment completed. Score recorded.");
      
      // Navigate back after 3 seconds
      setTimeout(() => {
        navigate("/select-patient");
      }, 3000);

    } catch (err) {
      console.error("Error completing assessment:", err);
      speak("Error saving assessment results.");
    }
  };

  const styles = {
    container: {
      fontFamily: "Segoe UI, sans-serif",
      maxWidth: 800,
      margin: "40px auto",
      padding: 32,
      backgroundColor: "#f9fafb",
      borderRadius: 16,
      boxShadow: "0 4px 12px rgba(0, 0, 0, 0.1)",
    },
    header: {
      display: "flex",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: 24,
    },
    patientInfo: {
      backgroundColor: "#e0f2fe",
      padding: 16,
      borderRadius: 8,
      marginBottom: 24,
    },
    title: {
      fontSize: 28,
      fontWeight: "bold",
      color: "#1f2937",
      marginBottom: 16,
    },
    instruction: {
      fontSize: 18,
      color: "#374151",
      marginBottom: 24,
    },
    button: {
      backgroundColor: listening ? "#9ca3af" : "#10b981",
      color: "white",
      fontSize: 16,
      fontWeight: 500,
      padding: "12px 24px",
      border: "none",
      borderRadius: 8,
      cursor: listening ? "not-allowed" : "pointer",
      transition: "background-color 0.2s ease",
      marginRight: 12,
    },
    completeButton: {
      backgroundColor: "#3b82f6",
      color: "white",
      fontSize: 16,
      fontWeight: 500,
      padding: "12px 24px",
      border: "none",
      borderRadius: 8,
      cursor: "pointer",
    },
    responseText: {
      marginTop: 20,
      fontSize: 16,
      color: "#111827",
    },
    resultText: {
      fontSize: 18,
      fontWeight: "bold",
      marginTop: 8,
    },
    correct: {
      color: "#16a34a",
    },
    incorrect: {
      color: "#dc2626",
    },
    scoreDisplay: {
      fontSize: 20,
      fontWeight: "bold",
      margin: "20px 0",
    },
    completedMessage: {
      color: "#16a34a",
      fontSize: 18,
      fontWeight: "bold",
      marginTop: 20,
    }
  };

  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <h1 style={styles.title}>NIHSS 1B: Level of Consciousness Questions</h1>
      </div>

      {patient && (
        <div style={styles.patientInfo}>
          <h3>Patient: {patient.name}</h3>
          <p>HN: {patient.hn} | Age: {patient.age}</p>
        </div>
      )}

      <p style={styles.instruction}>
        Ask the patient: <strong>"What is the month?"</strong> and{" "}
        <strong>"What is your age?"</strong>
      </p>

      <div>
        <button
          onClick={handleStartListening}
          disabled={listening || completed}
          style={styles.button}
        >
          {listening ? "Listening..." : "Start Speech Recognition"}
        </button>

        <button
          onClick={handleCompleteAssessment}
          disabled={isCorrect === null || completed}
          style={styles.completeButton}
        >
          Complete Assessment
        </button>
      </div>

      <div style={styles.responseText}>
        {recognizedText && (
          <>
            <p><strong>Patient response:</strong> {recognizedText}</p>
            {isCorrect !== null && (
              <p
                style={{
                  ...styles.resultText,
                  ...(isCorrect ? styles.correct : styles.incorrect),
                }}
              >
                {isCorrect ? "✅ Correct (Score: 0)" : "❌ Incorrect (Score: 2)"}
              </p>
            )}
          </>
        )}
      </div>

      {completed && (
        <p style={styles.completedMessage}>
          Assessment completed successfully! Returning to patient list...
        </p>
      )}
    </div>
  );
}