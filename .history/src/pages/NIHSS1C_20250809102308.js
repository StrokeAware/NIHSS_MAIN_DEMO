import React, { useState, useEffect, useRef, useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { db } from "../firebase";
import { doc, updateDoc, Timestamp } from "firebase/firestore";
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
  const cameraRef = useRef(null); // stop handle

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
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "th-TH";
    const v = speechSynthesis.getVoices().find(v => v.lang === "th-TH");
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  }, []);

  const speakCommand = useCallback(() => {
    if (currentCommand < COMMANDS.length) {
      speak(`คำสั่งที่ ${currentCommand + 1}: ${COMMANDS[currentCommand]}`);
    }
  }, [currentCommand, speak]);

  const speakIntroMessages = useCallback(() => {
    INTRO_MESSAGES.forEach((msg, i) => setTimeout(() => speak(msg), i * 3000));
  }, [speak]);

  // ===== draw helpers =====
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
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (results.multiFaceLandmarks?.length) {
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
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!ctx) return;

    if (results.multiHandLandmarks?.length) {
      setHandDetected(true);
      const lms = results.multiHandLandmarks[0];
      setHandGesture(checkHandGesture(lms));

      if (process.env.NODE_ENV === "development") {
        drawConnectors(ctx, lms, HAND_CONNECTIONS, { color: "#00FF00", lineWidth: 2 });
        drawLandmarks(ctx, lms, { color: "#FF0000", lineWidth: 1 });
      }
    } else {
      setHandDetected(false);
      setHandGesture(null);
    }
  }, [checkHandGesture]);

  // ===== init (no MediaPipe Camera) =====
  const initializeMediaPipe = useCallback(async () => {
    try {
      console.log("[init] requesting camera...");
      setError(null);

      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      if (!videoRef.current) return;

      videoRef.current.srcObject = stream;
      videoRef.current.playsInline = true;
      videoRef.current.muted = true;

      let loaded = false;
      const markLoaded = (from) => {
        if (loaded) return;
        loaded = true;
        console.log("[init] video ready via", from);
        setLoading(false);
      };
      videoRef.current.onplaying = () => markLoaded("onplaying");
      videoRef.current.oncanplay = () => markLoaded("oncanplay");

      await videoRef.current.play().catch((e) => {
        console.warn("[init] video.play blocked:", e?.name || e);
        setError("เบราว์เซอร์บล็อคการเล่นวิดีโอ อาจต้องกดปุ่มเริ่มกล้อง");
      });

      setTimeout(() => {
        if (!loaded) setError("กล้องยังไม่เริ่มทำงาน ตรวจสิทธิ์กล้องหรืออุปกรณ์อีกครั้ง");
      }, 6000);

      // init hands
      const hands = new Hands({ locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${f}` });
      hands.setOptions({ maxNumHands: 1, modelComplexity: 1, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
      hands.onResults(handleHandResults);
      handsRef.current = hands;

      // init face mesh
      const faceMesh = new FaceMesh({ locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${f}` });
      faceMesh.setOptions({ maxNumFaces: 1, refineLandmarks: true, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
      faceMesh.onResults(handleFaceResults);
      faceMeshRef.current = faceMesh;

      // loop
      let running = true;
      const loop = async () => {
        if (!running || !videoRef.current) return;
        try {
          await faceMesh.send({ image: videoRef.current });
          await hands.send({ image: videoRef.current });
        } catch (e) { console.error("mediapipe error:", e); }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);

      // stop handle
      cameraRef.current = {
        stop: () => {
          running = false;
          stream.getTracks().forEach(t => t.stop());
        }
      };
    } catch (e) {
      console.error("[init] getUserMedia failed:", e);
      setError(`เริ่มกล้องไม่สำเร็จ: ${e?.name || e}`);
      setLoading(true);
    }
  }, [handleFaceResults, handleHandResults]);

  const startCameraManually = async () => {
    setLoading(true);
    await initializeMediaPipe();
  };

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

    // ลองเริ่มกล้องอัตโนมัติก่อน ถ้าถูกบล็อคจะโชว์ปุ่ม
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
      display: "flex",
      alignItems: "center",
      gap: 8,
    },
    statusText: {
      fontSize: 16,
      fontWeight: 500,
    },
    commandList: {
      margin: "16px 0",
      paddingLeft: 20,
    },
    commandItem: {
      margin: "8px 0",
      display: "flex",
      alignItems: "center",
      gap: 8,
    },
    commandStatus: {
      fontSize: 14,
      display: "flex",
      alignItems: "center",
      gap: 4,
    },
    completed: { color: "#16a34a" },
    notCompleted: { color: "#dc2626" },
    buttonContainer: {
      display: "flex",
      gap: 12,
      marginTop: 20,
      flexWrap: "wrap",
    },
    button: {
      backgroundColor: "#75f5ef",
      color: "#000",
      fontSize: 14,
      fontWeight: 500,
      padding: "10px 20px",
      border: "none",
      borderRadius: 8,
      cursor: "pointer",
      display: "flex",
      alignItems: "center",
      gap: 8,
      minWidth: 180,
      justifyContent: "center",
    },
    completeButton: { backgroundColor: "#10b981", color: "#fff" },
    disabledButton: { opacity: 0.7, cursor: "not-allowed" },
    responseText: {
      marginTop: 16,
      fontSize: 14,
      color: "#111827",
      display: "flex",
      alignItems: "center",
      gap: 8,
    },
    resultText: {
      fontSize: 16,
      fontWeight: "bold",
      marginTop: 8,
      padding: 12,
      borderRadius: 8,
    },
    correct: { backgroundColor: "#f0fdf4", color: "#16a34a" },
    incorrect: { backgroundColor: "#fef2f2", color: "#dc2626" },
    completedMessage: {
      color: "#16a34a",
      fontSize: 16,
      fontWeight: "bold",
      marginTop: 16,
      display: "flex",
      alignItems: "center",
      gap: 8,
    },
    loadingContainer: {
      display: "flex",
      justifyContent: "center",
      alignItems: "center",
      minHeight: 200,
      gap: 12,
      flexDirection: "column",
    },
    errorContainer: {
      backgroundColor: "#fef2f2",
      color: "#dc2626",
      padding: 16,
      borderRadius: 8,
      margin: "16px 0",
    },
  };

  if (!patient || !assessment) {
    return (
      <div style={styles.container}>
        <div style={styles.errorContainer}>
          <p>ไม่พบข้อมูลผู้ป่วยหรือการประเมิน</p>
          <button style={styles.button} onClick={() => navigate("/select-patient")}>
            กลับไปหน้ารายชื่อผู้ป่วย
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <h1 style={styles.title}>NIHSS 1C: การทำตามคำสั่ง</h1>
      </div>

      <div style={styles.patientInfo}>
        <h3>ชื่อผู้ป่วย: {patient.name}</h3>
        <p>HN: {patient.hn} | อายุ: {patient.age} ปี</p>
        {rtpa && <p>ได้รับยาละลายลิ่มเลือด (rtPA)</p>}
      </div>

      {/* Error + Retry */}
      {error && (
        <div style={styles.errorContainer}>
          <p>{error}</p>
          <button style={styles.button} onClick={startCameraManually}>เริ่มกล้อง / ลองใหม่</button>
        </div>
      )}

      {/* Loading + manual start button (กัน autoplay block) */}
      {loading && (
        <div style={styles.loadingContainer}>
          <PulseLoader color="#75f5ef" size={15} />
          <button style={styles.button} onClick={startCameraManually}>เริ่มกล้อง / ลองใหม่</button>
        </div>
      )}

      {!loading && !assessmentStarted && (
        <div>
          <p style={styles.instruction}>กรุณาพูดว่า "พร้อมแล้ว" เพื่อเริ่มการทดสอบ</p>
          <div style={styles.responseText}>
            <strong>สถานะไมค์:</strong>
            {listening ? (<><FaMicrophone color="#16a34a" /> กำลังฟัง...</>) : (<><FaMicrophoneSlash color="#dc2626" /> ปิดอยู่</>)}
          </div>
          {recognizedText && (
            <div style={styles.responseText}>
              <strong>คำที่ได้ยิน:</strong> {recognizedText}
            </div>
          )}
        </div>
      )}

      {!loading && assessmentStarted && (
        <>
          <p style={styles.instruction}>ให้ผู้ป่วยทำตามคำสั่ง 2 คำสั่งต่อไปนี้:</p>

          <div style={styles.commandDisplay}>
            {currentCommand < COMMANDS.length ? (
              <p>คำสั่งปัจจุบัน: "{COMMANDS[currentCommand]}"</p>
            ) : (
              <p>ทำครบทั้งสองคำสั่งแล้ว</p>
            )}
          </div>

          <div style={styles.statusContainer}>
            {currentCommand === 0 && (
              <div style={styles.statusBox}>
                {eyesOpen ? <FaEye size={20} color="#16a34a" /> : <FaEyeSlash size={20} color="#dc2626" />}
                <span style={styles.statusText}>สถานะตา: {eyesOpen ? "ลืมตา" : "หลับตา"}</span>
              </div>
            )}

            {currentCommand === 1 && (
              <div style={styles.statusBox}>
                {handDetected ? (
                  handGesture === "กำมือ" ? (
                    <FaHandRock size={20} color="#3b82f6" />
                  ) : handGesture === "แบมือ" ? (
                    <FaHandPaper size={20} color="#3b82f6" />
                  ) : (
                    <FaHandPaper size={20} color="#94a3b8" />
                  )
                ) : (
                  <FaHandPaper size={20} color="#dc2626" />
                )}
                <span style={styles.statusText}>
                  {handDetected ? (handGesture ? `ตรวจพบ: ${handGesture}` : "ตรวจพบมือ แต่ยังไม่พบท่าทางที่กำหนด") : "กรุณายกมือขึ้นเพื่อตรวจสอบ"}
                </span>
              </div>
            )}
          </div>

          <div style={styles.cameraContainer}>
            <video ref={videoRef} style={styles.video} playsInline muted />
            <canvas ref={canvasRef} style={styles.canvas} width={640} height={480} />
          </div>

          <div style={styles.commandList}>
            {COMMANDS.map((command, index) => (
              <div key={index} style={styles.commandItem}>
                <span>{command}</span>
                {commandsCompleted[index] !== undefined && (
                  <span style={{ ...styles.commandStatus, ...(commandsCompleted[index] ? styles.completed : styles.notCompleted) }}>
                    {commandsCompleted[index] ? (<><FaCheck /> ทำแล้ว</>) : (<><FaTimes /> ยังไม่ได้ทำ</>)}
                  </span>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      <div style={styles.buttonContainer}>
        {currentCommand >= COMMANDS.length && score !== null && (
          <button
            onClick={handleCompleteAssessment}
            disabled={completed || loading}
            style={{ ...styles.button, ...styles.completeButton, ...(completed || loading ? styles.disabledButton : {}) }}
          >
            {loading ? <PulseLoader color="#ffffff" size={8} /> : "บันทึกผลการประเมิน"}
          </button>
        )}
        <button onClick={() => navigate("/select-patient")} style={styles.button}>ยกเลิกการประเมิน</button>
      </div>

      {recognizedText && currentCommand >= COMMANDS.length && (
        <div style={styles.responseText}>
          <p style={{ ...styles.resultText, ...(score === 0 ? styles.correct : styles.incorrect) }}>
            {getResultMessage()}
          </p>
        </div>
      )}

      {completed && <p style={styles.completedMessage}><FaCheck /> บันทึกผลเรียบร้อย กำลังกลับไปหน้ารายชื่อผู้ป่วย...</p>}
    </div>
  );
}
