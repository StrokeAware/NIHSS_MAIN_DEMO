import React, { useState, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { db } from "../firebase";
import { doc, updateDoc, Timestamp } from "firebase/firestore";
import "./1BNIHSS.css";

export default function NIHSS1B() {
  const location = useLocation();
  const navigate = useNavigate();
  const [listening, setListening] = useState(false);
  const [recognizedText, setRecognizedText] = useState("");
  const [isCorrect, setIsCorrect] = useState(null);
  const [score, setScore] = useState(0);
  const [completed, setCompleted] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [micError, setMicError] = useState(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const recognitionRef = useRef(null);
  const speechTimeoutRef = useRef(null);

  const { patient, assessment, rtpa } = location.state || {};
  const thaiMonth = new Date().toLocaleString("th-TH", { month: "long" }).toLowerCase();
  const correctAge = patient?.age?.toString() || "70";

  // Initialize speech recognition
  useEffect(() => {
    if (!patient || !assessment) {
      navigate("/select-patient");
      return;
    }

    // Check browser support
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
      setMicError("เบราว์เซอร์นี้ไม่รองรับการจดจำเสียง กรุณาใช้ Chrome หรือ Edge");
      return;
    }

    try {
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      recognitionRef.current = new SpeechRecognition();
      recognitionRef.current.lang = "th-TH";
      recognitionRef.current.continuous = false;
      recognitionRef.current.interimResults = false;

      recognitionRef.current.onresult = (event) => {
        const transcript = event.results[0][0].transcript.toLowerCase();
        handleSpeechResult(transcript);
      };

      recognitionRef.current.onerror = (event) => {
        console.error("Recognition error:", event.error);
        setListening(false);
        const errors = {
          'no-speech': 'ไม่พบเสียงพูด',
          'audio-capture': 'ไมโครโฟนไม่ทำงาน',
          'not-allowed': 'ไมโครโฟนถูกปิดใช้งาน',
          default: 'เกิดข้อผิดพลาดในการจดจำเสียง'
        };
        setMicError(errors[event.error] || errors.default);
      };

      recognitionRef.current.onend = () => {
        if (!completed) setTimeout(startListening, 500);
      };

      requestMicrophonePermission();
      speak("กรุณาพูดว่า 'พร้อมแล้ว' เมื่อคุณพร้อมที่จะเริ่ม");
    } catch (error) {
      setMicError("ไม่สามารถเริ่มการจดจำเสียงได้");
    }

    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.abort();
      }
      window.speechSynthesis.cancel();
      if (speechTimeoutRef.current) {
        clearTimeout(speechTimeoutRef.current);
      }
    };
  }, [patient, assessment, navigate]);

  useEffect(() => {
    if (isReady && !completed && !isSpeaking) {
      speak("เดือนอะไร และคุณอายุเท่าไหร่");
    }
  }, [isReady, completed, isSpeaking]);

  const requestMicrophonePermission = async () => {
    try {
      await navigator.mediaDevices.getUserMedia({ audio: true });
      setMicError(null);
      startListening();
    } catch (err) {
      console.error("ไมโครโฟนถูกปฏิเสธ:", err);
      setMicError("ไมโครโฟนถูกปิดใช้งาน กรุณาอนุญาตการเข้าถึงไมโครโฟน");
    }
  };

  const startListening = () => {
    if (!recognitionRef.current || completed || listening) return;
    try {
      setListening(true);
      setRecognizedText("");
      setMicError(null);
      recognitionRef.current.start();
    } catch (err) {
      console.error("Failed to start:", err);
      setListening(false);
      setMicError("ไม่สามารถเริ่มการจดจำเสียงได้");
      setTimeout(startListening, 1000);
    }
  };

  const handleSpeechResult = (transcript) => {
    setRecognizedText(transcript);
    
    if (!isReady) {
      if (transcript.includes("พร้อมแล้ว")) {
        setIsReady(true);
      }
    } else {
      const isMonthCorrect = transcript.includes(thaiMonth);
      const isAgeCorrect = transcript.includes(correctAge);
      const correct = isMonthCorrect && isAgeCorrect;
      setIsCorrect(correct);
      setScore(correct ? 0 : 2);
      
      if (correct) {
        handleCompleteAssessment();
      }
    }
    
    setListening(false);
  };

  const speak = (text) => {
    if (isSpeaking || !window.speechSynthesis) return;
    
    setIsSpeaking(true);
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "th-TH";
    
    utterance.onend = () => {
      setIsSpeaking(false);
      if (!listening && !completed) {
        startListening();
      }
    };
    
    utterance.onerror = (event) => {
      console.error("Speech synthesis error:", event);
      setIsSpeaking(false);
    };
    
    window.speechSynthesis.speak(utterance);
  };

  const handleCompleteAssessment = async () => {
    try {
      const assessmentRef = doc(db, "medicalRecords", assessment.id);
      await updateDoc(assessmentRef, {
        score1B: score,
        updatedAt: Timestamp.now(),
      });

      setCompleted(true);
      speak("บันทึกผลการประเมินเรียบร้อยแล้ว");

      setTimeout(() => {
        navigate("/nihss1c", {
          state: { patient, assessment: { ...assessment, score1B: score }, rtpa }
        });
      }, 3000);
    } catch (err) {
      console.error("Error completing assessment:", err);
      speak("เกิดข้อผิดพลาดในการบันทึกผล");
    }
  };

  const retryMicrophone = () => {
    setMicError(null);
    requestMicrophonePermission();
  };

  return (
    <div className="nihss-container">
      <div className="header">
        <h1>NIHSS 1B: ถามคำถามเรื่องการรับรู้</h1>
      </div>

      {patient && (
        <div className="patient-info">
          <h3>ชื่อผู้ป่วย: {patient.name}</h3>
          <p>HN: {patient.hn} | อายุ: {patient.age} ปี</p>
        </div>
      )}

      {!isReady ? (
        <p className="instruction">
          กรุณาพูดว่า <strong>"พร้อมแล้ว"</strong> เพื่อเริ่มการประเมิน
        </p>
      ) : (
        <p className="instruction">
          ให้ผู้ป่วยตอบคำถาม: <strong>"เดือนอะไร?"</strong> และ{" "}
          <strong>"อายุเท่าไหร่?"</strong>
        </p>
      )}

      <div className={`mic-status ${listening ? 'active' : ''}`}>
        <svg className="mic-icon" viewBox="0 0 24 24">
          <path d={listening 
            ? "M12,2A3,3 0 0,1 15,5V11A3,3 0 0,1 12,14A3,3 0 0,1 9,11V5A3,3 0 0,1 12,2M19,11C19,14.53 16.39,17.44 13,17.93V21H11V17.93C7.61,17.44 5,14.53 5,11H7A5,5 0 0,0 12,16A5,5 0 0,0 17,11H19Z" 
            : "M19,11C19,14.53 16.39,17.44 13,17.93V21H11V17.93C7.61,17.44 5,14.53 5,11H7A5,5 0 0,0 12,16A5,5 0 0,0 17,11H19M12,1A3,3 0 0,1 15,4V8A3,3 0 0,1 12,11A3,3 0 0,1 9,8V4A3,3 0 0,1 12,1Z"} />
        </svg>
        <span>{listening ? "กำลังฟังเสียง..." : "ไมโครโฟนพร้อมใช้งาน"}</span>
      </div>

      {isReady && (
        <div className="ready-status">
          สถานะ: พร้อมเริ่มการประเมินแล้ว
        </div>
      )}

      {micError && (
        <div className="error-box">
          <p>{micError}</p>
          <button 
            onClick={retryMicrophone}
            className="retry-button"
          >
            ลองอีกครั้ง
          </button>
        </div>
      )}

      <div className="response-text">
        {recognizedText && (
          <>
            <p><strong>คำตอบของผู้ป่วย:</strong> {recognizedText}</p>
            {isCorrect !== null && (
              <p className={`result-text ${isCorrect ? 'correct' : 'incorrect'}`}>
                {isCorrect ? "✅ ถูกต้อง (คะแนน: 0)" : "❌ ไม่ถูกต้อง (คะแนน: 2)"}
              </p>
            )}
          </>
        )}
      </div>

      {completed && (
        <p className="completed-message">
          บันทึกผลเรียบร้อย กำลังไปยังแบบประเมินการทำตามคำสั่ง...
        </p>
      )}
    </div>
  );
}