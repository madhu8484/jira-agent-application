require('dotenv').config();
const express = require('express');
const bodyParser = require('body-parser');
const axios = require('axios');

const app = express();
const PORT = 3000;

// --- CONFIGURATION ---
const JIRA_DOMAIN = process.env.JIRA_HOST;
const PROJECT_KEY = process.env.JIRA_PROJECT_KEY;
const BOARD_ID = process.env.JIRA_BOARD_ID || 1; // Default to 1 if missing

const AUTH_HEADER = {
    'Authorization': `Basic ${Buffer.from(`${process.env.JIRA_EMAIL}:${process.env.JIRA_API_TOKEN}`).toString('base64')}`,
    'Accept': 'application/json',
    'Content-Type': 'application/json'
};

// Base URLs
const API_V3_URL = `https://${JIRA_DOMAIN}/rest/api/3`;
const AGILE_URL = `https://${JIRA_DOMAIN}/rest/agile/1.0`;

app.use(bodyParser.json());
app.use(express.static('public'));

// --- HELPER: ADF Text Format ---
function createADFDescription(text) {
    return {
        type: "doc",
        version: 1,
        content: [{ type: "paragraph", content: [{ type: "text", text: text }] }]
    };
}

// --- ENDPOINT 1: SEARCH BACKLOG (USING AGILE API) ---
app.get('/api/backlog-list', async (req, res) => {
    try {
        console.log(`📂 Fetching backlog for Board ID: ${BOARD_ID}`);
        
        // --- USING YOUR REQUESTED URL ---
        const url = `${AGILE_URL}/board/${BOARD_ID}/backlog`;
        
        const response = await axios.get(url, {
            headers: AUTH_HEADER,
            params: {
                maxResults: 50,
                fields: 'summary,description,status' // Only fetch what we need
            }
        });

        const issues = response.data.issues.map(issue => ({
            key: issue.key,
            summary: issue.fields.summary,
            // Agile API usually returns description as plain text or null
            description: issue.fields.description || "No description provided."
        }));

        res.json({ success: true, issues: issues });

    } catch (error) {
        console.error("Agile API Error:", error.response?.data || error.message);
        res.status(500).json({ 
            success: false, 
            error: "Failed to load backlog. Is the Board ID correct in .env? " + (error.response?.data?.errorMessages || error.message)
        });
    }
});

// --- ENDPOINT 2: APPROVE & CREATE STORY ---
app.post('/api/approve', async (req, res) => {
    const { originalKey, originalSummary } = req.body;
    console.log(`✅ Approving: ${originalKey}`);

    try {
        // 1. Create Issue (Using V3 API for creation)
        const createBody = {
            fields: {
                project: { key: PROJECT_KEY },
                summary: `Ready: ${originalSummary}`,
                description: createADFDescription(`Created from Backlog: ${originalKey}\n\n*Approved via App*`),
                issuetype: { name: "Story" }
            }
        };

        const createRes = await axios.post(`${API_V3_URL}/issue`, createBody, { headers: AUTH_HEADER });
        const newKey = createRes.data.key;
        console.log(`✨ Created: ${newKey}`);

        // 2. Link Issues
        await axios.post(`${API_V3_URL}/issueLink`, {
            type: { name: "Relates" }, 
            inwardIssue: { key: originalKey },
            outwardIssue: { key: newKey }
        }, { headers: AUTH_HEADER });
        
        console.log(`🔗 Linked ${newKey} to ${originalKey}`);

        res.json({ 
            success: true, 
            key: newKey, 
            link: `https://${JIRA_DOMAIN}/browse/${newKey}` 
        });

    } catch (error) {
        console.error("Create Error:", error.response?.data || error.message);
        res.status(500).json({ success: false, error: JSON.stringify(error.response?.data || error.message) });
    }
});

app.listen(PORT, () => {
    console.log(`🚀 Server running at http://localhost:${PORT}`);
});