import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { db } from '../firebase';
import { doc, setDoc, Timestamp } from 'firebase/firestore';
import './patientsinfo.css';

export default function NihssAssessment() {
  const { state } = useLocation();
  const navigate = useNavigate();
  const { patient } = state || {};
  
  const [assessment, setAssessment] = useState({
    rtpaDose: '',
    rtpaStartTime: '',
    initialScore: '',
    notes: '',
    nextAssessmentTime: ''
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setAssessment(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    
    if (!assessment.rtpaDose || !assessment.rtpaStartTime || !assessment.initialScore) {
      setError('Please fill in all required fields');
      setLoading(false);
      return;
    }

    try {
      const assessmentData = {
        patientId: patient.id,
        patientHN: patient.hn,
        patientName: patient.name,
        ...assessment,
        rtpaStartTime: Timestamp.fromDate(new Date(assessment.rtpaStartTime)),
        assessedAt: Timestamp.now()
      };

      await setDoc(doc(db, 'assessments', Date.now().toString()), assessmentData);
      navigate('/patients');
    } catch (err) {
      console.error('Error saving assessment:', err);
      setError('Failed to save assessment');
    } finally {
      setLoading(false);
    }
  };

  if (!patient) {
    return (
      <div className="error-container">
        <h2>Error: No patient data found</h2>

      </div>
    );
  }

  return (
    <div className="nihss-container">
      <h2>NIHSS Assessment for {patient.name}</h2>
      <div className="patient-info">
        <p><strong>HN:</strong> {patient.hn} | <strong>ID:</strong> {patient.idCard}</p>
        <p><strong>Age:</strong> {patient.age} | <strong>Gender:</strong> {patient.gender}</p>
        <p><strong>Stroke Type:</strong> {patient.stroketype}</p>
      </div>

      {error && <div className="error-message">{error}</div>}

      <form onSubmit={handleSubmit} className="assessment-form">
        <div className="form-section">
          <h3>rtPA Administration</h3>
          <div className="form-row">
            <div className="form-group">
              <label>rtPA Dose (mg) *</label>
              <input
                type="number"
                name="rtpaDose"
                value={assessment.rtpaDose}
                onChange={handleInputChange}
                required
              />
            </div>
            <div className="form-group">
              <label>Start Date/Time *</label>
              <input
                type="datetime-local"
                name="rtpaStartTime"
                value={assessment.rtpaStartTime}
                onChange={handleInputChange}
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
              onChange={handleInputChange}
              min="0"
              max="42"
              required
            />
          </div>
          <div className="form-group">
            <label>Notes</label>
            <textarea
              name="notes"
              value={assessment.notes}
              onChange={handleInputChange}
              rows="4"
            />
          </div>
        </div>

        <div className="form-actions">
          <button type="submit" disabled={loading} className="primary-btn">
            {loading ? 'Saving...' : 'Save Assessment'}
          </button>
          <button 
            type="button" 
            onClick={() => navigate('/patients')}
            className="secondary-btn"
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}