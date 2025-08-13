import React, { useState, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { doc, updateDoc, Timestamp } from "firebase/firestore";
import { db } from "../firebase";
import "./1BNIHSS.css";

export default function NIHSS1B() {
  const location = useLocation();
  const navigate = useNavigate();
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [score, setScore] = useState(0);
  const [isCompleted, setIsCompleted] = useState(false);
  const [currentQuestion, setCurrentQuestion] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [timeLeft, setTimeLeft] = useState(120); // 2 minutes in seconds
  const recognitionRef = useRef(null);
  const timerRef = useRef(null);

  const { patient, assessment, rtpa } = location.state || {};
  const thaiMonth = new Date().toLocaleString("th-TH", { month: "long" }).toLowerCase();
  const correctAge = patient?.age?.toString() || "";

  const questions = [
    { text: "เดือนนี้ชื่อเดือนอะไร?", answer: thaiMonth },
    { text: "คุณอายุเท่าไหร่?", answer: correctAge }
  ];

  // Timer countdown
  useEffect(() => {
    if (isCompleted) return;

    timerRef.current = setInterval(() => {
      setTimeLeft(prev => {
        if (prev <= 1) {
          clearInterval(timerRef.current);
          handleTimeUp();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timerRef.current);
  }, [isCompleted]);

  const handleTimeUp = () => {
    setScore(2);
    setIsCompleted(true);
    speak("หมดเวลา");
  };

  // Initialize speech recognition
  useEffect(() => {
    if (!patient || !assessment) {
      navigate("/select-patient");
      return;
    }

    try {
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      recognitionRef.current = new SpeechRecognition();
      recognitionRef.current.lang = "th-TH";
      recognitionRef.current.continuous = true;
      recognitionRef.current.interimResults = true;

      recognitionRef.current.onstart = () => {
        setIsListening(true);
      };

      recognitionRef.current.onresult = (event) => {
        let interimTranscript = '';
        let finalTranscript = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i][0].transcript.toLowerCase();
          if (event.results[i].isFinal) {
            finalTranscript += transcript;
            checkAnswer(finalTranscript);
          } else {
            interimTranscript += transcript;
          }
        }

        setTranscript(interimTranscript || finalTranscript);
      };

      recognitionRef.current.onerror = () => {
        setIsListening(false);
        restartListening();
      };

      recognitionRef.current.onend = () => {
        setIsListening(false);
        if (!isCompleted) {
          restartListening();
        }
      };

      speak("กรุณาพูดว่า 'พร้อมแล้ว' เพื่อเริ่มการประเมิน");
    } catch (error) {
      console.error("Speech recognition not supported", error);
    }

    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
      window.speechSynthesis.cancel();
      clearInterval(timerRef.current);
    };
  }, [patient, assessment, navigate]);

  // Handle completion and navigation
  useEffect(() => {
    if (isCompleted) {
      const timer = setTimeout(() => {
        navigateToNext();
      }, 2000);

      return () => clearTimeout(timer);
    }
  }, [isCompleted]);

  const navigateToNext = async () => {
    try {
      const assessmentRef = doc(db, "medicalRecords", assessment.id);
      await updateDoc(assessmentRef, {
        score1B: score,
        updatedAt: Timestamp.now(),
      });
    } catch (err) {
      console.error("Error saving assessment:", err);
    }
    
    navigate("/NIHSS1C", {
      state: { 
        patient, 
        assessment: { ...assessment, score1B: score }, 
        rtpa 
      }
    });
  };

  // Manual skip function
  const handleSkip = () => {
    setScore(2);
    setIsCompleted(true);
    speak("ข้ามการประเมิน");
  };

  // Question progression
  useEffect(() => {
    if (!isCompleted && currentQuestion < questions.length && attempts < 3) {
      speak(questions[currentQuestion].text);
    }
  }, [currentQuestion, attempts, isCompleted]);

  // Improved answer checking
  const checkAnswer = (answer) => {
    // Skip if age answer isn't set up properly
    if (currentQuestion === 1 && !correctAge) {
      setCurrentQuestion(prev => prev + 1);
      return;
    }

    const isCorrect = answer.includes(questions[currentQuestion].answer);
    
    if (isCorrect) {
      speak("ถูกต้อง");
      if (currentQuestion < questions.length - 1) {
        setCurrentQuestion(prev => prev + 1);
      } else {
        setScore(0);
        setIsCompleted(true);
      }
    } else if (currentQuestion === questions.length - 1) {
      const newAttempts = attempts + 1;
      setAttempts(newAttempts);
      
      if (newAttempts >= 3) {
        setScore(2);
        setIsCompleted(true);
      } else {
        speak("ไม่ถูกต้อง ลองอีกครั้ง");
        setCurrentQuestion(0);
      }
    }
  };

  const restartListening = () => {
    if (recognitionRef.current && !isCompleted) {
      setTimeout(() => {
        try {
          recognitionRef.current.start();
        } catch (error) {
          console.error("Error restarting recognition:", error);
        }
      }, 500);
    }
  };

  const speak = (text) => {
    if (isSpeaking || !window.speechSynthesis) return;
    
    window.speechSynthesis.cancel();
    setIsSpeaking(true);
    
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "th-TH";
    utterance.rate = 1;
    utterance.pitch = 1;
    
    utterance.onend = () => {
      setIsSpeaking(false);
      restartListening();
    };
    
    utterance.onerror = () => {
      setIsSpeaking(false);
    };
    
    window.speechSynthesis.speak(utterance);
  };

  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  return (
    <div className="nihss-container">
      <div className="header">
        <h1>การประเมิน NIHSS 1B: การรับรู้</h1>
      </div>

      {patient && (
        <div className="patient-info">
          <h3>ผู้ป่วย: {patient.name}</h3>
          <p>HN: {patient.hn} | อายุ: {patient.age} ปี</p>
        </div>
      )}

      <div className="assessment-area">
        <div className="time-display">
          เวลาที่เหลือ: <strong>{formatTime(timeLeft)}</strong>
        </div>

        <div className={`mic-status ${isListening ? 'active' : ''}`}>
          {isListening ? "กำลังฟัง..." : "ระบบพร้อมทำงาน"}
        </div>

        <div className="current-question">
          {currentQuestion < questions.length && !isCompleted ? (
            <>
              <p className="question-text">{questions[currentQuestion].text}</p>
              {attempts > 0 && <p className="attempt-count">(ลองครั้งที่ {attempts + 1})</p>}
            </>
          ) : null}
        </div>

        <div className="speech-result">
          {transcript && (
            <div className="transcript-box">
              <p className="transcript-label">ผู้ป่วยพูดว่า:</p>
              <p className="transcript-text">{transcript}</p>
            </div>
          )}
        </div>

        {!isCompleted && (
          <button 
            className="skip-button"
            onClick={handleSkip}
            disabled={isSpeaking}
          >
            ข้ามไป NIHSS 1C
          </button>
        )}

        {isCompleted && (
          <div className="completion-message">
            <p>กำลังไปยังแบบประเมิน NIHSS 1C...</p>
          </div>
        )}
      </div>
    </div>
  );
}