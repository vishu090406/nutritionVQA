const { GoogleGenerativeAI } = require('@google/generative-ai');
require('dotenv').config();

async function test() {
  console.log("Testing with gemini-2.5-flash...");
  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  
  try {
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });
    const result = await model.generateContent("Hello?");
    console.log("Response:", result.response.text());
  } catch (err) {
    console.error("2.5 Test Failed:", err);
  }
}

test();
