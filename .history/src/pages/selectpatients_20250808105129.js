import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { db } from "../firebase";
import { collection, getDocs, addDoc, doc, updateDoc, Timestamp, query, orderBy, limit } from "firebase/firestore";
import "./selectpatients.css";

export default function SelectPatient() {
  const navigate = useNavigate();
  const [patients, setPatients] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showAddForm, setShowAddForm] = useState(false);
  const [showAssessmentModal, setShowAssessmentModal] = useState(false);
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [newPatient, setNewPatient] = useState({
    idCard: "",
    name: "",
    age: "",
    gender: "Male",
    phone: "",
    contact: "",
    address: "",
    note: "",
    stroketype: "",
    doctor: ""
  });
  const [hnNumber, setHnNumber] = useState("");
  const [assessment, setAssessment] = useState({
    rtpaDose: "",
    rtpaStartTime: "",
    initialScore: "",
    notes: "",
    nextAssessmentInterval: "4",
    customAssessmentTime: "",
    assessor: ""
  });

  const assessmentIntervals = [
    { value: "1", label: "1 hour" },
    { value: "2", label: "2 hours" },
    { value: "4", label: "4 hours" },
    { value: "6", label: "6 hours" },
    { value: "12", label: "12 hours" },
    { value: "24", label: "24 hours" },
    { value: "custom", label: "Custom time" }
  ];

  const calculateNextAssessmentTime = () => {
    if (!assessment.rtpaStartTime) return null;
    
    const startTime = new Date(assessment.rtpaStartTime);
    
    if (assessment.nextAssessmentInterval === "custom") {
      if (!assessment.customAssessmentTime) return null;
      return new Date(assessment.customAssessmentTime);
    }
    
    const hours = parseInt(assessment.nextAssessmentInterval);
    return new Date(startTime.getTime() + hours * 60 * 60 * 1000);
  };

  useEffect(() => {
    const loadPatientsAndGenerateHN = async () => {
      setLoading(true);
      try {
        const q = query(collection(db, "patients"), orderBy("hn", "desc"), limit(1));
        const querySnapshot = await getDocs(q);
        
        let lastHN = 1000;
        if (!querySnapshot.empty) {
          lastHN = querySnapshot.docs[0].data().hn;
        }
        
        setHnNumber((lastHN + 1).toString());
        
        const allPatientsSnapshot = await getDocs(collection(db, "patients"));
        setPatients(allPatientsSnapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        })));
      } catch (err) {
        console.error("Error loading patients:", err);
        setError("Failed to load patient data");
      } finally {
        setLoading(false);
      }
    };

    loadPatientsAndGenerateHN();
  }, [showAddForm, showAssessmentModal]);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setNewPatient(prev => ({ ...prev, [name]: value }));
  };

  const handleAssessmentChange = (e) => {
    const { name, value } = e.target;
    setAssessment(prev => ({ ...prev, [name]: value }));
  };

  const handleAddPatient = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    if (!newPatient.idCard || !newPatient.name || !newPatient.age || 
        !newPatient.phone || !newPatient.contact || 
        !newPatient.stroketype || !newPatient.doctor) {
      setError("Please fill in all required fields");
      setLoading(false);
      return;
    }

    try {
      const docRef = await addDoc(collection(db, "patients"), {
        ...newPatient,
        hn: parseInt(hnNumber),
        age: Number(newPatient.age),
        createdAt: Timestamp.now(),
        lastAssessment: null,
        updatedAt: Timestamp.now(),
        status: "active"
      });

      const snapshot = await getDocs(collection(db, "patients"));
      setPatients(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
      
      setNewPatient({
        idCard: "",
        name: "",
        age: "",
        gender: "Male",
        phone: "",
        contact: "",
        address: "",
        note: "",
        stroketype: "",
        doctor: ""
      });
      setShowAddForm(false);
    } catch (err) {
      console.error("Error adding patient:", err);
      setError("Failed to add patient to database");
    } finally {
      setLoading(false);
    }
  };

  const handleBeginAssessment = (patient) => {
    setSelectedPatient(patient);
    setShowAssessmentModal(true);
    setAssessment({
      rtpaDose: "",
      rtpaStartTime: "",
      initialScore: "",
      notes: "",
      nextAssessmentInterval: "4",
      customAssessmentTime: "",
      assessor: ""
    });
  };

  const handleSubmitAssessment = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    if (!assessment.rtpaDose || !assessment.rtpaStartTime || 
        !assessment.initialScore || !assessment.assessor) {
      setError("Please fill in all required fields");
      setLoading(false);
      return;
    }

    const nextAssessmentTime = calculateNextAssessmentTime();
    if (!nextAssessmentTime) {
      setError("Please set a valid next assessment time");
      setLoading(false);
      return;
    }

    try {
      const rtpaStartDate = new Date(assessment.rtpaStartTime);
      
      // 1. Create rtPA treatment record
      const rtpaRecord = {
        patientId: selectedPatient.id,
        patientHN: selectedPatient.hn,
        patientName: selectedPatient.name,
        dose: parseFloat(assessment.rtpaDose),
        startTime: Timestamp.fromDate(rtpaStartDate),
        notes: assessment.notes,
        recordedAt: Timestamp.now(),
        recordedBy: assessment.assessor,
        type: "rtpa",
        status: "completed"
      };
      const rtpaRef = await addDoc(collection(db, "medicalRecords"), rtpaRecord);

      // 2. Create NIHSS assessment record
      const nihssRecord = {
        patientId: selectedPatient.id,
        patientHN: selectedPatient.hn,
        patientName: selectedPatient.name,
        score: parseInt(assessment.initialScore),
        notes: assessment.notes,
        assessmentTime: Timestamp.now(),
        nextAssessmentTime: Timestamp.fromDate(nextAssessmentTime),
        assessor: assessment.assessor,
        type: "nihss",
        status: "initial",
        rtpaReference: rtpaRef.id
      };
      const nihssRef = await addDoc(collection(db, "medicalRecords"), nihssRecord);

      // 3. Update patient record
      await updateDoc(doc(db, "patients", selectedPatient.id), {
        lastAssessment: Timestamp.now(),
        updatedAt: Timestamp.now(),
        status: "under_treatment",
        currentTreatment: {
          rtpaDose: parseFloat(assessment.rtpaDose),
          rtpaStartTime: rtpaStartDate.toISOString(),
          initialNihssScore: parseInt(assessment.initialScore),
          nextAssessmentTime: nextAssessmentTime.toISOString()
        }
      });

      navigate('/countdown', { 
        state: { 
          patient: {
            ...selectedPatient,
            status: "under_treatment",
            currentTreatment: {
              rtpaDose: parseFloat(assessment.rtpaDose),
              rtpaStartTime: rtpaStartDate.toISOString(),
              initialNihssScore: parseInt(assessment.initialScore),
              nextAssessmentTime: nextAssessmentTime.toISOString()
            }
          },
          assessment: {
            ...nihssRecord,
            id: nihssRef.id,
            assessmentTime: nihssRecord.assessmentTime.toDate().toISOString(),
            nextAssessmentTime: nextAssessmentTime.toISOString()
          },
          rtpa: {
            ...rtpaRecord,
            id: rtpaRef.id,
            startTime: rtpaStartDate.toISOString(),
            recordedAt: rtpaRecord.recordedAt.toDate().toISOString()
          }
        }
      });

    } catch (err) {
      console.error("Error saving assessment:", err);
      setError(`Failed to save assessment: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="select-patient-container">
      <header className="app-header">
        <h1>Patient Management</h1>
        {!showAddForm && (
          <button onClick={() => setShowAddForm(true)} className="primary-btn">
            + Add New Patient
          </button>
        )}
      </header>

      {error && <div className="error-message">{error}</div>}

      {showAddForm ? (
        <div className="patient-form-container">
          <div className="form-header">
            <h2>New Patient Registration</h2>
            <button onClick={() => setShowAddForm(false)} className="text-btn">
              ← Back to List
            </button>
          </div>

          <form onSubmit={handleAddPatient} className="patient-form">
            <div className="form-row">
              <div className="form-group">
                <label>ID Card Number *</label>
                <input
                  type="text"
                  name="idCard"
                  value={newPatient.idCard}
                  onChange={handleInputChange}
                  required
                />
              </div>
              <div className="form-group">
                <label>Hospital Number (HN)</label>
                <input
                  type="text"
                  value={`HN-${hnNumber}`}
                  readOnly
                  className="read-only-field"
                />
              </div>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label>Full Name *</label>
                <input
                  type="text"
                  name="name"
                  value={newPatient.name}
                  onChange={handleInputChange}
                  required
                />
              </div>
              <div className="form-group">
                <label>Age *</label>
                <input
                  type="number"
                  name="age"
                  value={newPatient.age}
                  onChange={handleInputChange}
                  required
                />
              </div>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label>Gender</label>
                <select
                  name="gender"
                  value={newPatient.gender}
                  onChange={handleInputChange}
                >
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                </select>
              </div>
              <div className="form-group">
                <label>Phone *</label>
                <input
                  type="tel"
                  name="phone"
                  value={newPatient.phone}
                  onChange={handleInputChange}
                  required
                />
              </div>
            </div>

            <div className="form-group">
              <label>Emergency Contact *</label>
              <input
                type="text"
                name="contact"
                value={newPatient.contact}
                onChange={handleInputChange}
                required
              />
            </div>

            <div className="form-row">
              <div className="form-group">
                <label>Stroke Type *</label>
                <select
                  name="stroketype"
                  value={newPatient.stroketype}
                  onChange={handleInputChange}
                  required
                >
                  <option value="">Select Type</option>
                  <option value="Ischemic stroke (Allowed rtPA used)">Ischemic</option>
                  <option value="Hemorrhagic stroke">Hemorrhagic</option>
                </select>
              </div>
              <div className="form-group">
                <label>Doctor *</label>
                <select
                  name="doctor"
                  value={newPatient.doctor}
                  onChange={handleInputChange}
                  required
                >
                  <option value="">Select Doctor</option>
                  <option value="Dr. Smith">Dr. Smith</option>
                  <option value="Dr. Tanaka">Dr. Tanaka</option>
                  <option value="Dr. Noppadol">Dr. Noppadol</option>
                </select>
              </div>
            </div>

            <div className="form-group">
              <label>Address</label>
              <input
                type="text"
                name="address"
                value={newPatient.address}
                onChange={handleInputChange}
              />
            </div>

            <div className="form-group">
              <label>Medical Notes</label>
              <textarea
                name="note"
                value={newPatient.note}
                onChange={handleInputChange}
                rows="4"
              />
            </div>

            <div className="form-actions">
              <button type="submit" disabled={loading} className="primary-btn">
                {loading ? "Saving..." : "Register Patient"}
              </button>
              <button 
                type="button"
                onClick={() => setShowAddForm(false)}
                className="secondary-btn"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      ) : (
        <div className="patient-list-container">
          <h2>Patient Records</h2>
          
          {loading ? (
            <div className="loading">Loading patients...</div>
          ) : patients.length === 0 ? (
            <div className="empty-state">
              <p>No patients registered</p>
              <button 
                onClick={() => setShowAddForm(true)}
                className="primary-btn1"
              >
                + Add First Patient
              </button>
            </div>
          ) : (
            <div className="patient-grid">
              {patients.map(patient => (
                <div key={patient.id} className="patient-card">
                  <div className="card-header">
                    <h3>{patient.name}</h3>
                    <div className="id-display">
                      <span className="id-card">ID: {patient.idCard}</span>
                      <span className="hn-number">HN-{patient.hn}</span>
                    </div>
                  </div>
                  <div className="card-body">
                    <div className="patient-detail">
                      <span>Age:</span>
                      <span>{patient.age}</span>
                    </div>
                    <div className="patient-detail">
                      <span>Gender:</span>
                      <span>{patient.gender}</span>
                    </div>
                    <div className="patient-detail">
                      <span>Phone:</span>
                      <span>{patient.phone}</span>
                    </div>
                    <div className="patient-detail">
                      <span>Emergency:</span>
                      <span>{patient.contact}</span>
                    </div>
                    <div className="patient-detail">
                      <span>Stroke Type:</span>
                      <span>{patient.stroketype}</span>
                    </div>
                    <div className="patient-detail">
                      <span>Doctor:</span>
                      <span>{patient.doctor}</span>
                    </div>
                    {patient.lastAssessment && (
                      <div className="patient-detail">
                        <span>Last Assessed:</span>
                        <span>
                          {new Date(patient.lastAssessment.seconds * 1000).toLocaleString()}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="card-footer">
                    <button 
                      onClick={() => handleBeginAssessment(patient)}
                      className="assessment-btn"
                    >
                      Begin Assessment
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {showAssessmentModal && selectedPatient && (
        <div className="modal-overlay">
          <div className="assessment-modal">
            <div className="modal-header">
              <h2>NIHSS Assessment for {selectedPatient.name}</h2>
              <button 
                onClick={() => setShowAssessmentModal(false)}
                className="close-btn"
              >
                &times;
              </button>
            </div>
            
            <div className="patient-info">
              <p><strong>HN:</strong> {selectedPatient.hn} | <strong>ID:</strong> {selectedPatient.idCard}</p>
              <p><strong>Age:</strong> {selectedPatient.age} | <strong>Gender:</strong> {selectedPatient.gender}</p>
              <p><strong>Stroke Type:</strong> {selectedPatient.stroketype}</p>
            </div>

            {error && <div className="error-message">{error}</div>}

            <form onSubmit={handleSubmitAssessment} className="assessment-form">
              <div className="form-section">
                <h3>rtPA Administration</h3>
                <div className="form-row">
                  <div className="form-group">
                    <label>rtPA Dose (mg) *</label>
                    <input
                      type="number"
                      name="rtpaDose"
                      value={assessment.rtpaDose}
                      onChange={handleAssessmentChange}
                      step="0.1"
                      min="0"
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label>Start Date/Time *</label>
                    <input
                      type="datetime-local"
                      name="rtpaStartTime"
                      value={assessment.rtpaStartTime}
                      onChange={handleAssessmentChange}
                      required
                    />
                  </div>
                </div>
              </div>

              <div className="form-section">
                <h3>Initial Assessment</h3>
                <div className="form-group">
                  <label>NIHSS Score (0-42) *</label>
                  <input
                    type="number"
                    name="initialScore"
                    value={assessment.initialScore}
                    onChange={handleAssessmentChange}
                    min="0"
                    max="42"
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Next Assessment Schedule *</label>
                  <select
                    name="nextAssessmentInterval"
                    value={assessment.nextAssessmentInterval}
                    onChange={handleAssessmentChange}
                  >
                    {assessmentIntervals.map(interval => (
                      <option key={interval.value} value={interval.value}>
                        {interval.label}
                      </option>
                    ))}
                  </select>
                </div>
                {assessment.nextAssessmentInterval === "custom" && (
                  <div className="form-group">
                    <label>Custom Assessment Time *</label>
                    <input
                      type="datetime-local"
                      name="customAssessmentTime"
                      value={assessment.customAssessmentTime}
                      onChange={handleAssessmentChange}
                    />
                  </div>
                )}
                <div className="form-group">
                  <label>Assessor Name *</label>
                  <input
                    type="text"
                    name="assessor"
                    value={assessment.assessor}
                    onChange={handleAssessmentChange}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Clinical Notes</label>
                  <textarea
                    name="notes"
                    value={assessment.notes}
                    onChange={handleAssessmentChange}
                    rows="4"
                  />
                </div>
              </div>

              <div className="form-actions">
                <button type="submit" disabled={loading} className="primary-btn">
                  {loading ? "Saving..." : "Submit Assessment"}
                </button>
                <button 
                  type="button"
                  onClick={() => setShowAssessmentModal(false)}
                  className="secondary-btn"
                  disabled={loading}
                >
                  Cancel
                </button>
                <button 
                    type="button" 
                    onClick={navigate("/NIHSS1B")}
                    className="Start-now"
                    disabled={loading}
                >
                    Start Assessment now
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}