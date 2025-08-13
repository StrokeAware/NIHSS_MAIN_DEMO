import React, { useState, useEffect, useRef, useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { db } from "../firebase";
import { doc, updateDoc, Timestamp } from "firebase/firestore";
// ❌ ไม่ใช้ Camera แล้ว จึงลบ import ออก
import { Hands, HAND_CONNECTIONS } from "@mediapipe/hands";
import { FaceMesh, FACEMESH_TESSELATION } from "@mediapipe/face_mesh";
import { PulseLoader } from "react-spinners";
import { FaMicrophone, FaMicrophoneSlash, FaCheck, FaTimes, FaHandPaper, FaHandRock, FaEye, FaEyeSlash } from "react-icons/fa";

// ===== constants =====
const COMMANDS = [
  "ลืมตาหลับตา",
  "ยกมือขึ้นและแสดงการกำมือและแบมือ"
];

const INTRO_MESSAGES = [
  "ตอนนี้จะทำการทดสอบการทำตามคำสั่ง",
  "กรุณาพูดว่า พร้อมแล้ว เมื่อคุณพร้อมที่จะเริ่ม"
];

const LEFT_EYE_INDICES = [33, 7, 163, 144, 145, 153, 154, 155, 133];
const RIGHT_EYE_INDICES = [362, 382, 381, 380, 374, 373, 390, 249, 263];

export default function NIHSS1C() {
  const location = useLocation();
  const navigate = useNavigate();
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  const [listening, setListening] = useState(false);
  const [recognizedText, setRecognizedText] = useState("");
  const [score, setScore] = useState(null);
  const [completed, setCompleted] = useState(false);
  const [currentCommand, setCurrentCommand] = useState(-1);
  const [commandsCompleted, setCommandsCompleted] = useState([]);
  const [handDetected, setHandDetected] = useState(false);
  const [handGesture, setHandGesture] = useState(null);
  const [eyesOpen, setEyesOpen] = useState(false);
  const [assessmentStarted, setAssessmentStarted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const handsRef = useRef(null);
  const faceMeshRef = useRef(null);
  const recognitionRef = useRef(null);
  const cameraRef = useRef(null); // จะเก็บ stop handle เอง

  const { patient, assessment, rtpa } = location.state || {};

  // ===== speech =====
  const initializeSpeechRecognition = useCallback(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError("Browser ของคุณไม่รองรับการรับเสียงพูด");
      return null;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = "th-TH";
    recognition.continuous = true;
    recognition.interimResults = false;

    recognition.onstart = () => setListening(true);

    recognition.onresult = (event) => {
      const transcript = event.results[event.results.length - 1][0].transcript.toLowerCase();
      setRecognizedText(transcript);
      if (!assessmentStarted && transcript.includes("พร้อมแล้ว")) {
        setAssessmentStarted(true);
        speak("เริ่มการทดสอบตอนนี้");
        setCurrentCommand(0);
        setTimeout(() => speakCommand(), 1000);
        recognition.stop();
      }
    };

    recognition.onerror = () => {
      setListening(false);
      setTimeout(() => {
        if (!assessmentStarted && recognitionRef.current) recognitionRef.current.start();
      }, 1000);
    };

    recognition.onend = () => {
      setListening(false);
      if (!assessmentStarted && recognitionRef.current) recognitionRef.current.start();
    };

    return recognition;
  }, [assessmentStarted]);

  const speak = useCallback((text) => {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "th-TH";
    const voices = speechSynthesis.getVoices();
    const thaiVoice = voices.find(v => v.lang === "th-TH");
    if (thaiVoice) utterance.voice = thaiVoice;
    speechSynthesis.speak(utterance);
  }, []);

  const speakCommand = useCallback(() => {
    if (currentCommand < COMMANDS.length) {
      speak(`คำสั่งที่ ${currentCommand + 1}: ${COMMANDS[currentCommand]}`);
    }
  }, [currentCommand, speak]);

  const speakIntroMessages = useCallback(() => {
    INTRO_MESSAGES.forEach((message, i) => {
      setTimeout(() => speak(message), i * 3000);
    });
  }, [speak]);

  // ===== helpers: draw =====
  const drawLandmarks = (ctx, landmarks, options) => {
    const { color = "#FF0000", lineWidth = 1 } = options || {};
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    for (const lm of landmarks) {
      ctx.beginPath();
      ctx.arc(lm.x * ctx.canvas.width, lm.y * ctx.canvas.height, lineWidth * 2, 0, 2 * Math.PI);
      ctx.fillStyle = color;
      ctx.fill();
    }
  };

  const drawConnectors = (ctx, landmarks, connections, options) => {
    const { color = "#00FF00", lineWidth = 2 } = options || {};
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    for (const [s, e] of connections) {
      const start = landmarks[s];
      const end = landmarks[e];
      ctx.beginPath();
      ctx.moveTo(start.x * ctx.canvas.width, start.y * ctx.canvas.height);
      ctx.lineTo(end.x * ctx.canvas.width, end.y * ctx.canvas.height);
      ctx.stroke();
    }
  };

  // ===== vision: face/eye =====
  const detectEyeState = useCallback((landmarks) => {
    if (!landmarks) return;

    const isEyeOpen = (lms, idx) => {
      const vertical1 = Math.abs(lms[idx[1]].y - lms[idx[5]].y);
      const vertical2 = Math.abs(lms[idx[2]].y - lms[idx[4]].y);
      const horizontal = Math.abs(lms[idx[0]].x - lms[idx[3]].x);
      const ear = (vertical1 + vertical2) / (2 * horizontal);
      return ear > 0.2;
    };

    const leftEyeOpen = isEyeOpen(landmarks, LEFT_EYE_INDICES);
    const rightEyeOpen = isEyeOpen(landmarks, RIGHT_EYE_INDICES);
    setEyesOpen(leftEyeOpen || rightEyeOpen);
  }, []);

  const handleFaceResults = useCallback((results) => {
    const canvasElement = canvasRef.current;
    const ctx = canvasElement?.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvasElement.width, canvasElement.height);
    if (results.multiFaceLandmarks && results.multiFaceLandmarks.length > 0) {
      const lms = results.multiFaceLandmarks[0];
      detectEyeState(lms);
      if (process.env.NODE_ENV === "development") {
        drawConnectors(ctx, lms, FACEMESH_TESSELATION, { color: "#C0C0C0", lineWidth: 1 });
      }
    }
  }, [detectEyeState]);

  // ===== vision: hand =====
  const checkHandGesture = useCallback((landmarks) => {
    const fingertips = [4, 8, 12, 16, 20];
    const palmBase = 0;

    let isFist = true;
    for (let i = 1; i < fingertips.length; i++) {
      const tip = landmarks[fingertips[i]];
      const base = landmarks[palmBase];
      const d = Math.hypot(tip.x - base.x, tip.y - base.y);
      if (d > 0.15) { isFist = false; break; }
    }
    if (isFist) return "กำมือ";

    let isOpen = true;
    for (let i = 1; i < fingertips.length; i++) {
      const tip = landmarks[fingertips[i]];
      const base = landmarks[palmBase];
      const d = Math.hypot(tip.x - base.x, tip.y - base.y);
      if (d < 0.2) { isOpen = false; break; }
    }
    if (isOpen) return "แบมือ";
    return null;
  }, []);

  const handleHandResults = useCallback((results) => {
    const canvasElement = canvasRef.current;
    const ctx = canvasElement?.getContext("2d");
    if (!ctx) return;

    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
      setHandDetected(true);
      const lms = results.multiHandLandmarks[0];
      const gesture = checkHandGesture(lms);
      setHandGesture(gesture);

      if (process.env.NODE_ENV === "development") {
        drawConnectors(ctx, lms, HAND_CONNECTIONS, { color: "#00FF00", lineWidth: 2 });
        drawLandmarks(ctx, lms, { color: "#FF0000", lineWidth: 1 });
      }
    } else {
      setHandDetected(false);
      setHandGesture(null);
    }
  }, [checkHandGesture]);

  // ===== init media (no MediaPipe Camera) =====
  const initializeMediaPipe = useCallback(async () => {
    try {
      // 1) start camera
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      if (!videoRef.current) return;
      videoRef.current.srcObject = stream;
      videoRef.current.playsInline = true;
      videoRef.current.muted = true;

      await videoRef.current.play();
      setLoading(false); // กล้องติดแล้ว ปิดโหลดได้เลย

      // 2) init hands
      const hands = new Hands({
        locateFile: (f) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${f}`,
      });
      hands.setOptions({
        maxNumHands: 1,
        modelComplexity: 1,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      hands.onResults(handleHandResults);
      handsRef.current = hands;

      // 3) init face mesh
      const faceMesh = new FaceMesh({
        locateFile: (f) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${f}`,
      });
      faceMesh.setOptions({
        maxNumFaces: 1,
        refineLandmarks: true,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      faceMesh.onResults(handleFaceResults);
      faceMeshRef.current = faceMesh;

      // 4) process loop
      let running = true;
      const process = async () => {
        if (!running || !videoRef.current) return;
        try {
          await faceMesh.send({ image: videoRef.current });
          await hands.send({ image: videoRef.current });
        } catch (e) {
          console.error("MediaPipe processing error:", e);
        }
        requestAnimationFrame(process);
      };
      requestAnimationFrame(process);

      // 5) stop handle
      cameraRef.current = {
        stop: () => {
          running = false;
          stream.getTracks().forEach(t => t.stop());
        }
      };
    } catch (error) {
      console.error("Initialization error:", error);
      setError("เกิดข้อผิดพลาดในการเริ่มต้นระบบกล้องและเซ็นเซอร์");
      setLoading(false);
    }
  }, [handleFaceResults, handleHandResults]);

  // ===== monitors =====
  useEffect(() => {
    if (currentCommand === 0) {
      let eyeStateChanges = 0;
      let lastState = eyesOpen;
      let timer;
      const itv = setInterval(() => {
        if (eyesOpen !== lastState) {
          eyeStateChanges++;
          lastState = eyesOpen;
          clearTimeout(timer);
          timer = setTimeout(() => {
            if (eyeStateChanges >= 2) {
              const done = [...commandsCompleted];
              done[currentCommand] = true;
              setCommandsCompleted(done);
              speak("ดีมาก ต่อไป");
              setCurrentCommand(1);
              setTimeout(() => speakCommand(), 1000);
              clearInterval(itv);
            }
          }, 2000);
        }
      }, 500);
      return () => clearInterval(itv);
    }
  }, [currentCommand, eyesOpen, commandsCompleted, speak, speakCommand]);

  useEffect(() => {
    if (currentCommand === 1 && handDetected) {
      let changes = 0;
      let last = handGesture;
      let timer;
      const itv = setInterval(() => {
        if (handGesture && handGesture !== last) {
          changes++;
          last = handGesture;
          clearTimeout(timer);
          timer = setTimeout(() => {
            if (changes >= 2) {
              const done = [...commandsCompleted];
              done[currentCommand] = true;
              setCommandsCompleted(done);
              const correct = done.filter(Boolean).length;
              let sc = 2;
              if (correct === 2) { sc = 0; speak("การทดสอบเสร็จสมบูรณ์ คุณทำได้ดีมาก"); }
              else if (correct === 1) { sc = 1; speak("การทดสอบเสร็จสมบูรณ์ คุณทำได้บางส่วน"); }
              setScore(sc);
              clearInterval(itv);
            }
          }, 2000);
        }
      }, 500);
      return () => clearInterval(itv);
    }
  }, [currentCommand, handGesture, handDetected, commandsCompleted, speak]);

  // ===== main init/cleanup =====
  useEffect(() => {
    if (!patient || !assessment) {
      navigate("/select-patient");
      return;
    }

    setLoading(true);

    const recognition = initializeSpeechRecognition();
    if (recognition) recognitionRef.current = recognition;

    initializeMediaPipe();
    speakIntroMessages();

    return () => {
      if (handsRef.current) handsRef.current.close();
      if (faceMeshRef.current) faceMeshRef.current.close();
      if (recognitionRef.current) recognitionRef.current.stop();
      if (cameraRef.current) cameraRef.current.stop();
      window.speechSynthesis.cancel();
    };
  }, [patient, assessment, navigate, initializeMediaPipe, initializeSpeechRecognition, speakIntroMessages]);

  // ===== save =====
  const handleCompleteAssessment = async () => {
    try {
      setLoading(true);
      const assessmentRef = doc(db, "medicalRecords", assessment.id);
      await updateDoc(assessmentRef, {
        score1C: score,
        status: "completed",
        completedAt: Timestamp.now(),
      });
      const patientRef = doc(db, "patients", patient.id);
      await updateDoc(patientRef, {
        lastAssessment: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });
      setCompleted(true);
      speak("บันทึกผลการประเมินเรียบร้อยแล้ว");
      setTimeout(() => navigate("/select-patient"), 3000);
    } catch (err) {
      speak("เกิดข้อผิดพลาดในการบันทึกผล");
      setError("เกิดข้อผิดพลาดในการบันทึกผล");
    } finally {
      setLoading(false);
    }
  };

  const getResultMessage = () => {
    const correct = commandsCompleted.filter(Boolean).length;
    if (correct === 2) return "✅ ทำตามคำสั่งได้ครบทั้งสองอย่าง (คะแนน: 0)";
    if (correct === 1) return "⚠️ ทำตามคำสั่งได้เพียงอย่างเดียว (คะแนน: 1)";
    return "❌ ทำตามคำสั่งไม่ได้ทั้งสองอย่าง (คะแนน: 2)";
  };

  // ===== styles =====
  const styles = {
    container: {
      fontFamily: "'Segoe UI', 'Prompt', sans-serif",
      maxWidth: 800,
      margin: "20px auto",
      padding: "20px",
      backgroundColor: "#f9fafb",
      borderRadius: 12,
      boxShadow: "0 2px 8px rgba(0, 0, 0, 0.1)",
    },
    header: {
      display: "flex",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: 20,
      flexWrap: "wrap",
    },
    patientInfo: {
      backgroundColor: "#75f5ef",
      padding: 12,
      borderRadius: 8,
      marginBottom: 20,
      fontSize: 14,
    },
    title: {
      fontSize: 24,
      fontWeight: "bold",
      color: "#1f2937",
      marginBottom: 12,
    },
    instruction: {
      fontSize: 16,
      color: "#374151",
      marginBottom: 20,
      lineHeight: 1.5,
    },
    cameraContainer: {
      position: "relative",
      width: "100%",
      maxWidth: 640,
      height: 0,
      paddingBottom: "75%",
      margin: "20px auto",
      border: "2px solid #3b82f6",
      borderRadius: 8,
      backgroundColor: "#000",
      overflow: "hidden",
    },
    video: {
      position: "absolute",
      top: 0,
      left: 0,
      width: "100%",
      height: "100%",
      objectFit: "cover",
    },
    canvas: {
      position: "absolute",
      top: 0,
      left: 0,
      width: "100%",
      height: "100%",
      objectFit: "cover",
    },
    commandDisplay: {
      fontSize: 18,
      fontWeight: "bold",
      color: "#1e40af",
      margin: "16px 0",
      minHeight: 60,
      backgroundColor: "#eff6ff",
      padding: 12,
      borderRadius: 8,
    },
    statusContainer: {
      display: "flex",
      flexWrap: "wrap",
      gap: 16,
      margin: "16px 0",
    },
    statusBox: {
      flex: 1,
      minWidth: 200,
      backgroundColor: "#f0fdf4",
      padding: 12,
      borderRadius: 8,
      display
      