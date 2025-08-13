import React, { useState, useEffect, useRef, useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { db } from "../firebase";
import { doc, updateDoc, Timestamp } from "firebase/firestore";
import { Camera } from "@mediapipe/camera_utils";
import { Hands, HAND_CONNECTIONS } from "@mediapipe/hands";
import { FaceMesh, FACEMESH_TESSELATION } from "@mediapipe/face_mesh";
import { PulseLoader } from "react-spinners";
import { FaMicrophone, FaMicrophoneSlash, FaCheck, FaTimes, FaHandPaper, FaHandRock, FaEye, FaEyeSlash } from "react-icons/fa";

// Constants for better maintainability
const COMMANDS = [
  "ลืมตาหลับตา",
  "ยกมือขึ้นและแสดงการกำมือและแบมือ"
];

const INTRO_MESSAGES = [
  "ตอนนี้จะทำการทดสอบการทำตามคำสั่ง",
  "กรุณาพูดว่า พร้อมแล้ว เมื่อคุณพร้อมที่จะเริ่ม"
];

// Landmark indices for eye contours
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
  const cameraRef = useRef(null);

  const { patient, assessment, rtpa } = location.state || {};
  
  // Initialize speech recognition
  const initializeSpeechRecognition = useCallback(() => {
    console.log("Initializing speech recognition...");
    
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      console.error("Speech Recognition API not supported");
      setError("Browser ของคุณไม่รองรับการรับเสียงพูด");
      return null;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "th-TH";
    recognition.continuous = true;
    recognition.interimResults = false;

    recognition.onstart = () => {
      console.log("Speech recognition started");
      setListening(true);
    };

    recognition.onresult = (event) => {
      const transcript = event.results[event.results.length - 1][0].transcript.toLowerCase();
      console.log("Recognized speech:", transcript);
      setRecognizedText(transcript);
      
      if (!assessmentStarted && transcript.includes("พร้อมแล้ว")) {
        console.log("Detected 'พร้อมแล้ว' - starting assessment");
        setAssessmentStarted(true);
        speak("เริ่มการทดสอบตอนนี้");
        setCurrentCommand(0);
        setTimeout(() => speakCommand(), 1000);
        recognition.stop();
      }
    };

    recognition.onerror = (event) => {
      console.error("Speech recognition error:", event.error);
      setListening(false);
      
      // Restart recognition after error
      setTimeout(() => {
        if (!assessmentStarted && recognitionRef.current) {
          console.log("Restarting speech recognition after error");
          recognitionRef.current.start();
        }
      }, 1000);
    };

    recognition.onend = () => {
      console.log("Speech recognition ended");
      setListening(false);
      if (!assessmentStarted && recognitionRef.current) {
        console.log("Restarting speech recognition");
        recognitionRef.current.start();
      }
    };

    return recognition;
  }, [assessmentStarted]);

  // Speak function with error handling
  const speak = useCallback((text) => {
    if (!window.speechSynthesis) {
      console.error("Speech synthesis not supported");
      return;
    }
    
    // Cancel any ongoing speech
    window.speechSynthesis.cancel();
    
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "th-TH";
    
    // Wait for voices to be loaded
    const voices = speechSynthesis.getVoices();
    const thaiVoice = voices.find(voice => voice.lang === "th-TH");
    
    if (thaiVoice) {
      utterance.voice = thaiVoice;
    }
    
    utterance.onerror = (event) => {
      console.error("Speech synthesis error:", event.error);
    };
    
    speechSynthesis.speak(utterance);
  }, []);

  // Speak current command
  const speakCommand = useCallback(() => {
    if (currentCommand < COMMANDS.length) {
      speak(`คำสั่งที่ ${currentCommand + 1}: ${COMMANDS[currentCommand]}`);
    }
  }, [currentCommand, speak]);

  // Play introduction messages
  const speakIntroMessages = useCallback(() => {
    console.log("Playing introduction messages");
    INTRO_MESSAGES.forEach((message, index) => {
      setTimeout(() => {
        speak(message);
      }, index * 3000);
    });
  }, [speak]);

  // Detect eye state from landmarks
  const detectEyeState = useCallback((landmarks) => {
    if (!landmarks) return;
    
    const isEyeOpen = (landmarks, eyeIndices) => {
      const vertical1 = Math.abs(landmarks[eyeIndices[1]].y - landmarks[eyeIndices[5]].y);
      const vertical2 = Math.abs(landmarks[eyeIndices[2]].y - landmarks[eyeIndices[4]].y);
      const horizontal = Math.abs(landmarks[eyeIndices[0]].x - landmarks[eyeIndices[3]].x);
      
      const ear = (vertical1 + vertical2) / (2 * horizontal);
      return ear > 0.2;
    };
    
    const leftEyeOpen = isEyeOpen(landmarks, LEFT_EYE_INDICES);
    const rightEyeOpen = isEyeOpen(landmarks, RIGHT_EYE_INDICES);
    
    setEyesOpen(leftEyeOpen || rightEyeOpen);
  }, []);

  // Handle face mesh results
  const handleFaceResults = useCallback((results) => {
    const canvasElement = canvasRef.current;
    const canvasCtx = canvasElement?.getContext("2d");
    
    if (!canvasCtx || !results.multiFaceLandmarks) return;

    // Clear canvas
    canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);

    // Process face landmarks
    if (results.multiFaceLandmarks.length > 0) {
      const landmarks = results.multiFaceLandmarks[0];
      detectEyeState(landmarks);
      
      // Draw face mesh (only if needed for debugging)
      if (process.env.NODE_ENV === 'development') {
        drawConnectors(canvasCtx, landmarks, FACEMESH_TESSELATION, {
          color: "#C0C0C0",
          lineWidth: 1
        });
      }
    }
  }, [detectEyeState]);

  // Check hand gestures
  const checkHandGesture = useCallback((landmarks) => {
    const fingertips = [4, 8, 12, 16, 20]; 
    const palmBase = 0;
    
    // Check for fist gesture
    let isFist = true;
    for (let i = 1; i < fingertips.length; i++) {
      const tip = landmarks[fingertips[i]];
      const base = landmarks[palmBase];
      const distance = Math.sqrt(
        Math.pow(tip.x - base.x, 2) + Math.pow(tip.y - base.y, 2));
      
      if (distance > 0.15) {
        isFist = false;
        break;
      }
    }
    if (isFist) return "กำมือ";
    
    // Check for open hand gesture
    let isOpenHand = true;
    for (let i = 1; i < fingertips.length; i++) {
      const tip = landmarks[fingertips[i]];
      const base = landmarks[palmBase];
      const distance = Math.sqrt(
        Math.pow(tip.x - base.x, 2) + Math.pow(tip.y - base.y, 2));
      
      if (distance < 0.2) {
        isOpenHand = false;
        break;
      }
    }
    if (isOpenHand) return "แบมือ";
    
    return null;
  }, []);

  // Handle hand results
  const handleHandResults = useCallback((results) => {
    const canvasElement = canvasRef.current;
    const canvasCtx = canvasElement?.getContext("2d");
    
    if (!canvasCtx || !results.multiHandLandmarks) return;

    // Process hand landmarks
    if (results.multiHandLandmarks.length > 0) {
      setHandDetected(true);
      const landmarks = results.multiHandLandmarks[0];
      
      const gesture = checkHandGesture(landmarks);
      setHandGesture(gesture);
      
      // Draw hand landmarks (only if needed for debugging)
      if (process.env.NODE_ENV === 'development') {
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
  }, [checkHandGesture]);

  // Draw landmarks on canvas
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

  // Draw connectors on canvas
  const drawConnectors = (ctx, landmarks, connections, options) => {
    const { color = "#00FF00", lineWidth = 2 } = options || {};
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    
    for (const connection of connections) {
      const [startIdx, endIdx] = connection;
      const start = landmarks[startIdx];
      const end = landmarks[endIdx];
      
      ctx.beginPath();
      ctx.moveTo(start.x * ctx.canvas.width, start.y * ctx.canvas.height);
      ctx.lineTo(end.x * ctx.canvas.width, end.y * ctx.canvas.height);
      ctx.stroke();
    }
  };

  // Initialize mediapipe and camera
    const initializeMediaPipe = useCallback(async () => {
      try {
        console.log("Initializing MediaPipe...");
      
            // Initialize MediaPipe Hands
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


      // Initialize MediaPipe Face Mesh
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

      // Start camera
      if (videoRef.current) {
        console.log("Starting camera...");
        const camera = new Camera(videoRef.current, {
          onFrame: async () => {
            try {
              if (videoRef.current) {
                await faceMesh.send({ image: videoRef.current });
                await hands.send({ image: videoRef.current });
              }
            } catch (error) {
              console.error("MediaPipe processing error:", error);
            }
          },
          width: 640,
          height: 480
        });
        cameraRef.current = {
      stop: () => {
        isRunning = false;
        stream.getTracks().forEach(t => t.stop());
      }
    };
  } catch (error) {
    console.error("Initialization error:", error);
    setError("เกิดข้อผิดพลาดในการเริ่มต้นระบบกล้องและเซ็นเซอร์");
    setLoading(false);
  }
}, [handleFaceResults, handleHandResults]);
        await camera.start();
        cameraRef.current = camera;
        setLoading(false);
      }
    } catch (error) {
      console.error("Initialization error:", error);
      setError("เกิดข้อผิดพลาดในการเริ่มต้นระบบกล้องและเซ็นเซอร์");
      setLoading(false);
    }
  }, [handleFaceResults, handleHandResults]);

      let isRunning = true;
        const process = async () => {
          if (!isRunning || !videoRef.current) return;
          try {
            await faceMesh.send({ image: videoRef.current });
            await hands.send({ image: videoRef.current });
          } catch (e) {
            console.error("MediaPipe processing error:", e);
          }
          requestAnimationFrame(process);
        };
        requestAnimationFrame(process);

        
  // Monitor eye state for first command
  useEffect(() => {
    if (currentCommand === 0) {
      console.log("Monitoring eye state for command 0");
      let eyeStateChanges = 0;
      let lastEyeState = eyesOpen;
      let eyeChangeTimer;
      
      const eyeCheckInterval = setInterval(() => {
        if (eyesOpen !== lastEyeState) {
          eyeStateChanges++;
          lastEyeState = eyesOpen;
          
          clearTimeout(eyeChangeTimer);
          eyeChangeTimer = setTimeout(() => {
            if (eyeStateChanges >= 2) {
              console.log("Eye command completed");
              const newCommandsCompleted = [...commandsCompleted];
              newCommandsCompleted[currentCommand] = true;
              setCommandsCompleted(newCommandsCompleted);
              speak("ดีมาก ต่อไป");
              setCurrentCommand(1);
              setTimeout(() => speakCommand(), 1000);
              clearInterval(eyeCheckInterval);
            }
          }, 2000);
        }
      }, 500);

      return () => clearInterval(eyeCheckInterval);
    }
  }, [currentCommand, eyesOpen, commandsCompleted, speak, speakCommand]);

  // Monitor hand gestures for second command
  useEffect(() => {
    if (currentCommand === 1 && handDetected) {
      console.log("Monitoring hand gestures for command 1");
      let gestureChanges = 0;
      let lastGesture = handGesture;
      let gestureTimer;
      
      const gestureCheckInterval = setInterval(() => {
        if (handGesture && handGesture !== lastGesture) {
          gestureChanges++;
          lastGesture = handGesture;
          
          clearTimeout(gestureTimer);
          gestureTimer = setTimeout(() => {
            if (gestureChanges >= 2) {
              console.log("Hand command completed");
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
              clearInterval(gestureCheckInterval);
            }
          }, 2000);
        }
      }, 500);

      return () => clearInterval(gestureCheckInterval);
    }
  }, [currentCommand, handGesture, handDetected, commandsCompleted, speak]);

  // Main initialization effect
  useEffect(() => {
    if (!patient || !assessment) {
      navigate("/select-patient");
      return;
    }

    console.log("Initializing component...");
    setLoading(true);
    
    // Initialize speech recognition
    const recognition = initializeSpeechRecognition();
    if (recognition) {
      recognitionRef.current = recognition;
    }

    // Initialize mediapipe and camera
    initializeMediaPipe();

    // Play introduction messages
    speakIntroMessages();

    return () => {
      console.log("Cleaning up component...");
      if (handsRef.current) {
        handsRef.current.close();
      }
      if (faceMeshRef.current) {
        faceMeshRef.current.close();
      }
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
      if (cameraRef.current) {
        cameraRef.current.stop();
      }
      window.speechSynthesis.cancel();
    };
  }, [patient, assessment, navigate, initializeMediaPipe, initializeSpeechRecognition, speakIntroMessages]);

  // Complete assessment and save results
  const handleCompleteAssessment = async () => {
    try {
      console.log("Completing assessment...");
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

      setTimeout(() => {
        navigate("/select-patient");
      }, 3000);
    } catch (err) {
      console.error("Error completing assessment:", err);
      speak("เกิดข้อผิดพลาดในการบันทึกผล");
      setError("เกิดข้อผิดพลาดในการบันทึกผล");
    } finally {
      setLoading(false);
    }
  };

  // Get result message based on score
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

  // Styles with improved responsive design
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
      backgroundColor: "#75f5efff",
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
      paddingBottom: "75%", // 4:3 aspect ratio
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
      fontWeight: "500",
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
    completed: {
      color: "#16a34a",
    },
    notCompleted: {
      color: "#dc2626",
    },
    buttonContainer: {
      display: "flex",
      gap: 12,
      marginTop: 20,
      flexWrap: "wrap",
    },
    button: {
      backgroundColor: "#75f5efff ",
      color: "#000",
      border:"none",
      fontSize: 14,
      fontWeight: "500",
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
    completeButton: {
      backgroundColor: "#10b981",
    },
    disabledButton: {
      opacity: 0.7,
      cursor: "not-allowed",
    },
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
    correct: {
      backgroundColor: "#f0fdf4",
      color: "#16a34a",
    },
    incorrect: {
      backgroundColor: "#fef2f2",
      color: "#dc2626",
    },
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
          <button 
            style={styles.button} 
            onClick={() => navigate("/select-patient")}
          >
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

      {error && (
        <div style={styles.errorContainer}>
          <p>{error}</p>
        </div>
      )}

      {loading ? (
        <div style={styles.loadingContainer}>
          <PulseLoader color="#75f5efff" size={15} />
        </div>
      ) : !assessmentStarted ? (
        <div>
          <p style={styles.instruction}>กรุณาพูดว่า "พร้อมแล้ว" เพื่อเริ่มการทดสอบ</p>
          <div style={styles.responseText}>
            <strong>สถานะไมค์:</strong> 
            {listening ? (
              <>
                <FaMicrophone color="#16a34a" /> กำลังฟัง...
              </>
            ) : (
              <>
                <FaMicrophoneSlash color="#dc2626" /> ปิดอยู่
              </>
            )}
          </div>
          {recognizedText && (
            <div style={styles.responseText}>
              <strong>คำที่ได้ยิน:</strong> {recognizedText}
            </div>
          )}
        </div>
      ) : (
        <>
          <p style={styles.instruction}>
            ให้ผู้ป่วยทำตามคำสั่ง 2 คำสั่งต่อไปนี้:
          </p>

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
                <span style={styles.statusText}>
                  สถานะตา: {eyesOpen ? "ลืมตา" : "หลับตา"}
                </span>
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
                  {handDetected ? (
                    handGesture ? (
                      `ตรวจพบ: ${handGesture}`
                    ) : (
                      "ตรวจพบมือ แต่ยังไม่พบท่าทางที่กำหนด"
                    )
                  ) : (
                    "กรุณายกมือขึ้นเพื่อตรวจสอบ"
                  )}
                </span>
              </div>
            )}
          </div>

          <div style={styles.cameraContainer}>
            <video
              ref={videoRef}
              style={styles.video}
              playsInline
              muted
            />
            <canvas
              ref={canvasRef}
              style={styles.canvas}
              width={640}
              height={480}
            />
          </div>

          <div style={styles.commandList}>
            {COMMANDS.map((command, index) => (
              <div key={index} style={styles.commandItem}>
                <span>{command}</span>
                {commandsCompleted[index] !== undefined && (
                  <span style={{
                    ...styles.commandStatus,
                    ...(commandsCompleted[index] ? styles.completed : styles.notCompleted)
                  }}>
                    {commandsCompleted[index] ? (
                      <>
                        <FaCheck /> ทำแล้ว
                      </>
                    ) : (
                      <>
                        <FaTimes /> ยังไม่ได้ทำ
                      </>
                    )}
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
            style={{
              ...styles.button,
              ...styles.completeButton,
              ...(completed || loading ? styles.disabledButton : {})
            }}
          >
            {loading ? (
              <PulseLoader color="#ffffff" size={8} />
            ) : (
              "บันทึกผลการประเมิน"
            )}
          </button>
        )}

        <button
          onClick={() => navigate("/select-patient")}
          style={styles.button}
        >
          ยกเลิกการประเมิน
        </button>
      </div>

      {recognizedText && currentCommand >= COMMANDS.length && (
        <div style={styles.responseText}>
          <p
            style={{
              ...styles.resultText,
              ...(score === 0 ? styles.correct : styles.incorrect),
            }}
          >
            {getResultMessage()}
          </p>
        </div>
      )}

      {completed && (
        <p style={styles.completedMessage}>
          <FaCheck /> บันทึกผลเรียบร้อย กำลังกลับไปหน้ารายชื่อผู้ป่วย...
        </p>
      )}
    </div>
  );
}