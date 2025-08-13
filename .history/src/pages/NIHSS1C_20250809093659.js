import React, { useState, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { db } from "../firebase";
import { doc, updateDoc, Timestamp } from "firebase/firestore";
import { Camera } from "@mediapipe/camera_utils";
import { Hands, HAND_CONNECTIONS } from "@mediapipe/hands";

export default function NIHSS1C() {
  const location = useLocation();
  const navigate = useNavigate();
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [listening, setListening] = useState(false);
  const [recognizedText, setRecognizedText] = useState("");
  const [score, setScore] = useState(0);
  const [completed, setCompleted] = useState(false);
  const [currentCommand, setCurrentCommand] = useState(-1); // Start at -1 to wait for "ready"
  const [commandsCompleted, setCommandsCompleted] = useState([false, false]);
  const [handDetected, setHandDetected] = useState(false);
  const [handGesture, setHandGesture] = useState(null);
  const [assessmentStarted, setAssessmentStarted] = useState(false);
  const handsRef = useRef(null);

  const { patient, assessment, rtpa } = location.state || {};
  
  const commands = [
    "ลืมตาหลับตา",
    "ยกมือขึ้นและแสดงการกำมือและแบมือ"
  ];

  const introMessages = [
    "ตอนนี้จะทำการทดสอบการทำตามคำสั่ง",
    "กรุณาพูดว่า พร้อมแล้ว เมื่อคุณพร้อมที่จะเริ่ม"
  ];

  useEffect(() => {
    if (!patient || !assessment) {
      navigate("/select-patient");
      return;
    }

    // Initialize MediaPipe Hands
    const hands = new Hands({
      locateFile: (file) => {
        return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
      }
    });

    hands.setOptions({
      maxNumHands: 1,
      modelComplexity: 1,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5
    });

    hands.onResults((results) => {
      handleHandResults(results);
    });

    handsRef.current = hands;

    // Start camera
    if (videoRef.current) {
      const camera = new Camera(videoRef.current, {
        onFrame: async () => {
          if (videoRef.current) {
            await hands.send({ image: videoRef.current });
          }
        },
        width: 640,
        height: 480
      });
      camera.start();
    }

    // Play introduction messages
    speakIntroMessages();

    return () => {
      if (handsRef.current) {
        handsRef.current.close();
      }
    };
  }, [patient, assessment, navigate]);

  const speakIntroMessages = () => {
    introMessages.forEach((message, index) => {
      setTimeout(() => {
        speak(message);
        // After last intro message, start listening for "พร้อมแล้ว"
        if (index === introMessages.length - 1) {
          setTimeout(() => handleStartListening(), 1000);
        }
      }, index * 3000);
    });
  };

  const handleHandResults = (results) => {
    const canvasElement = canvasRef.current;
    const canvasCtx = canvasElement.getContext("2d");
    
    // Clear canvas
    canvasCtx.save();
    canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
    
    // Draw camera feed
    canvasCtx.drawImage(
      results.image, 0, 0, canvasElement.width, canvasElement.height);
    
    // Check for hand presence
    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
      setHandDetected(true);
      
      // Detect hand gesture (simplified)
      const landmarks = results.multiHandLandmarks[0];
      const isFist = checkFistGesture(landmarks);
      const isOpenHand = checkOpenHandGesture(landmarks);
      
      if (isFist) {
        setHandGesture("กำมือ");
      } else if (isOpenHand) {
        setHandGesture("แบมือ");
      } else {
        setHandGesture(null);
      }
      
      // Draw hand landmarks
      for (const landmarks of results.multiHandLandmarks) {
        drawConnectors(canvasCtx, landmarks, HAND_CONNECTIONS, {
          color: "#00FF00",
          lineWidth: 2
        });
        drawLandmarks(canvasCtx, landmarks, {
          color: "#FF0000",
          lineWidth: 1
        });
      }
    } else {
      setHandDetected(false);
      setHandGesture(null);
    }
    
    canvasCtx.restore();
  };

  const checkFistGesture = (landmarks) => {
    const fingertips = [4, 8, 12, 16, 20]; 
    const palmBase = 0; // Wrist
    
    for (let i = 1; i < fingertips.length; i++) { // Skip thumb
      const tip = landmarks[fingertips[i]];
      const base = landmarks[palmBase];
      const distance = Math.sqrt(
        Math.pow(tip.x - base.x, 2) + Math.pow(tip.y - base.y, 2));
      
      if (distance > 0.15) { // Threshold may need adjustment
        return false;
      }
    }
    return true;
  };

  const checkOpenHandGesture = (landmarks) => {
    const fingertips = [4, 8, 12, 16, 20];
    const palmBase = 0;
    
    for (let i = 1; i < fingertips.length; i++) { // Skip thumb
      const tip = landmarks[fingertips[i]];
      const base = landmarks[palmBase];
      const distance = Math.sqrt(
        Math.pow(tip.x - base.x, 2) + Math.pow(tip.y - base.y, 2));
      
      if (distance < 0.2) { // Threshold may need adjustment
        return false;
      }
    }
    return true;
  };

  const drawLandmarks = (ctx, landmarks, options) => {
    const { color = "#FF0000", lineWidth = 1 } = options || {};
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    
    for (const landmark of landmarks) {
      ctx.beginPath();
      ctx.arc(
        landmark.x * ctx.canvas.width,
        landmark.y * ctx.canvas.height,
        lineWidth * 2, 0, 2 * Math.PI);
      ctx.fillStyle = color;
      ctx.fill();
    }
  };

  const drawConnectors = (ctx, landmarks, connections, options) => {
    const { color = "#00FF00", lineWidth = 2 } = options || {};
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    
    for (const connection of connections) {
      const [startIdx, endIdx] = connection;
      const start = landmarks[startIdx];
      const end = landmarks[endIdx];
      
      ctx.beginPath();
      ctx.moveTo(
        start.x * ctx.canvas.width,
        start.y * ctx.canvas.height);
      ctx.lineTo(
        end.x * ctx.canvas.width,
        end.y * ctx.canvas.height);
      ctx.stroke();
    }
  };

  const speak = (text) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "th-TH";
    speechSynthesis.speak(utterance);
  };

  const speakCommand = () => {
    if (currentCommand < commands.length) {
      if (currentCommand === 0) {
        speak("คำสั่งแรก: กรุณาลืมตาหลับตา เมื่อทำเสร็จแล้ว พูดว่า ทำแล้ว");
      } else if (currentCommand === 1) {
        speak("คำสั่งที่สอง: กรุณายกมือขึ้นและแสดงการกำมือและแบมือ");
      }
    }
  };

  const handleStartListening = () => {
    const recognition = new (window.SpeechRecognition || window.webkitSpeechRecognition)();
    recognition.lang = "th-TH";
    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onstart = () => {
      setListening(true);
      setRecognizedText("");
    };

    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript.toLowerCase();
      setRecognizedText(transcript);
      
      // Check if patient is ready
      if (!assessmentStarted && transcript.includes("พร้อมแล้ว")) {
        setAssessmentStarted(true);
        speak("เริ่มการทดสอบตอนนี้");
        setCurrentCommand(0);
        setTimeout(() => speakCommand(), 1000);
      }
      
      // For eye command (first command)
      else if (currentCommand === 0) {
        const performedAction = transcript.includes("ทำแล้ว") || 
                              transcript.includes("เสร็จแล้ว") ||
                              transcript.includes("เรียบร้อย");
        
        const newCommandsCompleted = [...commandsCompleted];
        newCommandsCompleted[currentCommand] = performedAction;
        setCommandsCompleted(newCommandsCompleted);
        
        if (performedAction) {
          speak("ดีมาก ต่อไป");
          setCurrentCommand(1);
          setTimeout(() => speakCommand(), 1000);
        } else {
          speak("กรุณาลองอีกครั้ง");
        }
      }
      
      setListening(false);
    };

    recognition.onerror = (event) => {
      console.error("Speech recognition error", event.error);
      setListening(false);
    };

    recognition.onend = () => {
      setListening(false);
      // If assessment hasn't started, keep listening for "พร้อมแล้ว"
      if (!assessmentStarted) {
        setTimeout(() => handleStartListening(), 1000);
      }
    };

    recognition.start();
  };

  useEffect(() => {
    if (currentCommand === 1 && handDetected) {
      if (handGesture === "กำมือ" || handGesture === "แบมือ") {
        const timer = setTimeout(() => {
          const newCommandsCompleted = [...commandsCompleted];
          newCommandsCompleted[currentCommand] = true;
          setCommandsCompleted(newCommandsCompleted);
          
          const correctCount = newCommandsCompleted.filter(Boolean).length;
          let calculatedScore;
          
          if (correctCount === 2) {
            calculatedScore = 0;
            speak("การทดสอบเสร็จสมบูรณ์ คุณทำได้ดีมาก");
          } else if (correctCount === 1) {
            calculatedScore = 1;
            speak("การทดสอบเสร็จสมบูรณ์ คุณทำได้บางส่วน");
          } else {
            calculatedScore = 2;
            speak("การทดสอบเสร็จสมบูรณ์");
          }
          
          setScore(calculatedScore);
        }, 3000);
        
        return () => clearTimeout(timer);
      }
    }
  }, [currentCommand, handGesture, handDetected]);

  const handleCompleteAssessment = async () => {
    try {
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

      setTimeout(() => {
        navigate("/select-patient");
      }, 3000);
    } catch (err) {
      console.error("Error completing assessment:", err);
      speak("เกิดข้อผิดพลาดในการบันทึกผล");
    }
  };

  const getResultMessage = () => {
    const correctCount = commandsCompleted.filter(Boolean).length;
    
    if (correctCount === 2) {
      return "✅ ทำตามคำสั่งได้ครบทั้งสองอย่าง (คะแนน: 0)";
    } else if (correctCount === 1) {
      return "⚠️ ทำตามคำสั่งได้เพียงอย่างเดียว (คะแนน: 1)";
    } else {
      return "❌ ทำตามคำสั่งไม่ได้ทั้งสองอย่าง (คะแนน: 2)";
    }
  };

/*----------------------------------------------------------------*/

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
    cameraContainer: {
      position: "relative",
      width: 640,
      height: 480,
      margin: "20px auto",
      border: "2px solid #3b82f6",
      borderRadius: 8,
    },
    video: {
      position: "absolute",
      width: "100%",
      height: "100%",
      objectFit: "cover",
    },
    canvas: {
      position: "absolute",
      width: "100%",
      height: "100%",
      objectFit: "cover",
    },
    commandDisplay: {
      fontSize: 20,
      fontWeight: "bold",
      color: "#1e40af",
      margin: "20px 0",
      minHeight: 60,
    },
    commandList: {
      margin: "16px 0",
      paddingLeft: 24,
    },
    commandItem: {
      margin: "8px 0",
      display: "flex",
      alignItems: "center",
    },
    commandStatus: {
      marginLeft: 8,
      fontSize: 16,
    },
    completed: {
      color: "#16a34a",
    },
    notCompleted: {
      color: "#dc2626",
    },
    handStatus: {
      fontSize: 18,
      margin: "10px 0",
      fontWeight: "bold",
      color: "#1e40af",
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





/*-----------------------------------------------------*/





  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <h1 style={styles.title}>NIHSS 1C: การทำตามคำสั่ง</h1>
      </div>

      {patient && (
        <div style={styles.patientInfo}>
          <h3>ชื่อผู้ป่วย: {patient.name}</h3>
          <p>HN: {patient.hn} | อายุ: {patient.age} ปี</p>
        </div>
      )}

      {!assessmentStarted ? (
        <div>
          <p style={styles.instruction}>กรุณาพูดว่า "พร้อมแล้ว" เพื่อเริ่มการทดสอบ</p>
          {recognizedText && (
            <p style={styles.responseText}>
              <strong>คำตอบของผู้ป่วย:</strong> {recognizedText}
            </p>
          )}
        </div>
      ) : (
        <>
          <p style={styles.instruction}>
            ให้ผู้ป่วยทำตามคำสั่ง 2 คำสั่งต่อไปนี้:
          </p>

          <div style={styles.commandDisplay}>
            {currentCommand < commands.length ? (
              <p>คำสั่งปัจจุบัน: "{commands[currentCommand]}"</p>
            ) : (
              <p>ทำครบทั้งสองคำสั่งแล้ว</p>
            )}
          </div>

          {currentCommand === 1 && (
            <div style={styles.handStatus}>
              {handDetected ? (
                handGesture ? (
                  <p>ตรวจพบ: {handGesture}</p>
                ) : (
                  <p>ตรวจพบมือ แต่ยังไม่พบท่าทางที่กำหนด</p>
                )
              ) : (
                <p>กรุณายกมือขึ้นเพื่อตรวจสอบ</p>
              )}
            </div>
          )}

          <div style={styles.cameraContainer}>
            <video
              ref={videoRef}
              style={styles.video}
              playsInline
            />
            <canvas
              ref={canvasRef}
              style={styles.canvas}
              width={640}
              height={480}
            />
          </div>

          <div style={styles.commandList}>
            {commands.map((command, index) => (
              <div key={index} style={styles.commandItem}>
                <span>{command}</span>
                {commandsCompleted[index] !== undefined && (
                  <span style={{
                    ...styles.commandStatus,
                    ...(commandsCompleted[index] ? styles.completed : styles.notCompleted)
                  }}>
                    {commandsCompleted[index] ? "✓ ทำแล้ว" : "✗ ยังไม่ได้ทำ"}
                  </span>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      <div>
        {!assessmentStarted ? (
          <button
            onClick={handleStartListening}
            disabled={listening}
            style={styles.button}
          >
            {listening ? "กำลังฟัง..." : "เริ่มการฟังเสียง"}
          </button>
        ) : currentCommand === 0 ? (
          <button
            onClick={handleStartListening}
            disabled={listening || completed}
            style={styles.button}
          >
            {listening ? "กำลังฟัง..." : "เริ่มการฟังเสียง"}
          </button>
        ) : null}

        <button
          onClick={handleCompleteAssessment}
          disabled={currentCommand < commands.length || completed}
          style={styles.completeButton}
        >
          บันทึกผลการประเมิน
        </button>
      </div>

      <div style={styles.responseText}>
        {recognizedText && (
          <>
            <p><strong>คำตอบของผู้ป่วย:</strong> {recognizedText}</p>
            {currentCommand >= commands.length && (
              <p
                style={{
                  ...styles.resultText,
                  ...(score === 0 ? styles.correct : styles.incorrect),
                }}
              >
                {getResultMessage()}
              </p>
            )}
          </>
        )}
      </div>

      {completed && (
        <p style={styles.completedMessage}>
          บันทึกผลเรียบร้อย กำลังกลับไปหน้ารายชื่อผู้ป่วย...
        </p>
      )}
    </div>
  );
}