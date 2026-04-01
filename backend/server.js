const express = require('express');
const cors = require('cors');
const multer = require('multer');
const dotenv = require('dotenv');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { spawn } = require('child_process');
const fs = require('fs').promises;
const path = require('path');
const os = require('os');

dotenv.config();

const app = express();
const port = process.env.PORT || 5000;

// Initialize Gemini API
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

app.use(cors());
app.use(express.json());

const storage = multer.memoryStorage();
const upload = multer({ storage: storage });


const SYSTEM_PROMPT = `You are a multimodal nutrition analysis backend system.

Input:
* An image of food (optional)
* A text description of food (optional)
* A user question (optional)

Your tasks:
1. Identify the food item(s).
2. Estimate portion size (small, medium, large).
3. Provide a nutritional breakdown including:
   * Calories (kcal)
   * Protein (g)
   * Carbohydrates (g)
   * Fats (g)
4. List micronutrients:
   * Vitamins
   * Minerals
5. Provide health insights:
   * Benefits
   * Risks
6. If a user question is provided, answer it based on the food and nutrients.

Rules:
* Be realistic and approximate values (do not hallucinate extreme numbers)
* Keep explanations short and clear
* Always assume common serving sizes if not clear

Output format (STRICT JSON ONLY):
{
"food_name": "",
"portion_size": "",
"calories": "",
"macronutrients": {
"protein": "",
"carbs": "",
"fats": ""
},
"micronutrients": {
"vitamins": [],
"minerals": []
},
"health_insights": {
"benefits": [],
"risks": []
},
"answer": ""
}`;

/**
 * Runs the Python CNN inference script on the provided image buffer.
 */
async function runCNNInference(imageBuffer) {
    const tempDir = os.tmpdir();
    const tempFilePath = path.join(tempDir, `nutriscan_upload_${Date.now()}.png`);
    
    try {
        await fs.writeFile(tempFilePath, imageBuffer);

        return new Promise((resolve, reject) => {
            // Path to venv python and script
            const pythonPath = path.join(__dirname, 'venv', 'Scripts', 'python.exe');
            const scriptPath = path.join(__dirname, 'predict.py');

            const pyProcess = spawn(pythonPath, [scriptPath, tempFilePath]);

            let output = '';
            let errorOutput = '';

            pyProcess.stdout.on('data', (data) => {
                output += data.toString();
            });

            pyProcess.stderr.on('data', (data) => {
                errorOutput += data.toString();
            });

            pyProcess.on('close', async (code) => {
                // Cleanup temp file
                try { await fs.unlink(tempFilePath); } catch (e) {
                    console.error("Temp file cleanup error:", e);
                }

                if (code !== 0) {
                    console.error("Python Error:", errorOutput);
                    return resolve({ error: "CNN Inference failed", message: errorOutput });
                }

                try {
                    const result = JSON.parse(output.trim());
                    resolve(result);
                } catch (parseErr) {
                    console.error("Failed to parse CNN output:", output);
                    resolve({ error: "Invalid CNN output structure" });
                }
            });
        });
    } catch (err) {
        console.error("CNN Execution Error:", err);
        return { error: err.message };
    }
}

// Endpoint for image analysis
app.post('/api/analyze', upload.single('image'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: "No image uploaded" });
        }

        // 1. Run local CNN inference
        console.log("Starting local CNN analysis...");
        const cnnResult = await runCNNInference(req.file.buffer);
        console.log("CNN Recognition Result:", cnnResult);

        // 2. Prepare Gemini Prompt with CNN insights if available
        const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

        let contextualPrompt = SYSTEM_PROMPT;
        if (cnnResult && !cnnResult.error && cnnResult.confidence > 0.4) {
            contextualPrompt += `\n\nHYBRID INSIGHT: A local CNN model identified this as "${cnnResult.food_name}" with ${Math.round(cnnResult.confidence * 100)}% confidence. If this appears correct, use "${cnnResult.food_name}" as the primary identification and provide its specific nutritional data.`;
            
            if (cnnResult.nutrition && Object.keys(cnnResult.nutrition).length > 0) {
                contextualPrompt += `\nKnown nutrition for this item (per 100g/unit): ${JSON.stringify(cnnResult.nutrition)}. Please use these values as a baseline for your estimation.`;
            }
        }

        const parts = [
            { text: contextualPrompt },
            {
                inlineData: {
                    data: req.file.buffer.toString("base64"),
                    mimeType: req.file.mimetype
                }
            }
        ];

        // 3. Generate content with Gemini
        console.log("Calling Gemini API for full analysis...");
        const result = await model.generateContent(parts);
        const responseText = result.response.text();

        // 4. Clean and parse output
        const cleanJson = responseText.replace(/```json|```/g, "").trim();
        
        try {
            const parsedData = JSON.parse(cleanJson);
            
            // Add metadata about the recognition engine
            parsedData.recognition_engine = cnnResult && !cnnResult.error ? "Hybrid (CNN + Gemini)" : "Gemini AI";
            if (cnnResult && cnnResult.food_name) {
                parsedData.cnn_candidate = cnnResult.food_name;
            }

            res.json(parsedData);
        } catch (parseError) {
            console.error("Failed to parse Gemini output:", responseText);
            res.status(500).json({ error: "Failed to parse AI output as JSON" });
        }

    } catch (err) {
        console.error("Analysis Error:", err);
        res.status(500).json({ error: err.message });
    }
});

// Endpoint for text-only analysis
app.post('/api/analyze-text', async (req, res) => {
    try {
        const { text } = req.body;
        if (!text) {
            return res.status(400).json({ error: "No text provided" });
        }

        console.log("Processing text analysis for:", text);
        const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

        const prompt = `${SYSTEM_PROMPT}\n\nUSER INPUT: "${text}"`;
        const result = await model.generateContent(prompt);
        const responseText = result.response.text();

        const cleanJson = responseText.replace(/```json|```/g, "").trim();
        try {
            const parsedData = JSON.parse(cleanJson);
            parsedData.recognition_engine = "Gemini Text Processor";
            res.json(parsedData);
        } catch (parseError) {
            console.error("Failed to parse Gemini output:", responseText);
            res.status(500).json({ error: "Failed to parse AI output as JSON" });
        }
    } catch (err) {
        console.error("Text Analysis Error:", err);
        res.status(500).json({ error: err.message });
    }
});

// Endpoint for chatbot conversation
app.post('/api/chat', async (req, res) => {
    try {
        const { messages, context } = req.body;
        if (!messages || messages.length === 0) {
            return res.status(400).json({ error: "No messages provided" });
        }

        console.log("Contextual chat request...");
        const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });
        
        let chatContext = `You are a helpful nutrition assistant. You previously analyzed this food for the user: ${JSON.stringify(context)}. 
        Answer follow-up questions accurately and helpfully based on this context. 
        If the user asks about something unrelated, mention that you're here to help with their nutrition journey.`;

        const lastMessage = messages[messages.length - 1].content;
        
        const result = await model.generateContent(`${chatContext}\n\nUser Question: ${lastMessage}`);
        const responseText = result.response.text();

        res.json({ response: responseText });
    } catch (err) {
        console.error("Chat Error:", err);
        res.status(500).json({ error: err.message });
    }
});

app.listen(port, () => {
    console.log(`NutritionVQA Backend listening at http://localhost:${port}`);
});
