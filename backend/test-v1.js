const { GoogleGenerativeAI } = require('@google/generative-ai');
require('dotenv').config();

async function test() {
  console.log("Testing with v1 endpoint...");
  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  // Note: The SDK currently defaults to v1beta for some models.
  
  try {
    const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" }, { apiVersion: 'v1' });
    const result = await model.generateContent("Hello?");
    console.log("Response:", result.response.text());
  } catch (err) {
    console.error("v1 Test Failed:", err);
  }
}

test();
