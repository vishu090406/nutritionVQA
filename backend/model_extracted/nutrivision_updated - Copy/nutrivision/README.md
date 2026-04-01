# NutriVision 🥗

AI-powered food tracking app using your CNN model trained on Food101.

## Project Structure

```
nutrivision/
├── app.py                  # Flask backend
├── requirements.txt
├── model/
│   └── food_model.keras    ← PLACE YOUR MODEL HERE
├── static/
│   ├── css/main.css
│   ├── js/
│   │   ├── main.js
│   │   └── dashboard.js
│   └── uploads/            ← auto-created
└── templates/
    ├── base.html
    ├── login.html
    ├── register.html
    ├── profile_setup.html
    ├── dashboard.html
    └── history.html
```

## Setup

### 1. Install dependencies
```bash
pip install -r requirements.txt
```

### 2. Add your model
Copy your `.keras` file to:
```
nutrivision/model/food_model.keras
```
> **Note:** If the model file is not found, the app runs in **demo mode** — it still works but returns random food predictions. This is great for testing the UI.

### 3. Run
```bash
python app.py
```
Visit → http://localhost:5000

---

## Features

- 📸 **Food Photo Upload** — Drag & drop or click to upload
- 🧠 **CNN Prediction** — Your Food101 model identifies the dish
- 🥗 **Nutrition Data** — Hardcoded for all 101 Food101 classes (calories, protein, carbs, fat, fiber, sugar)
- 📊 **Daily Progress** — Animated progress bars tracking your intake vs targets
- 🎯 **Personalised Targets** — BMR/TDEE calculation based on your profile
- 🏋️ **Goal Support** — Lose weight, gain weight, build muscle, maintain
- 📅 **History** — Full log of all meals with thumbnails
- 📈 **Weekly Chart** — 7-day calorie bar chart

## Model Requirements

Your CNN model should:
- Accept input shape `(224, 224, 3)` normalised to `[0, 1]`
- Output 101 classes sorted **alphabetically** by Food101 class name

If your model uses a different input size, update the `img.resize((224, 224))` line in `predict_food()` in `app.py`.

The 101 class names are sorted alphabetically — make sure your model's output indices match that ordering.
