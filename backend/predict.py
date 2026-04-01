import sys
import os
import json
import numpy as np
from PIL import Image
import tensorflow as tf
import csv

# Set up paths
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.path.join(BASE_DIR, 'model', 'best_model.keras')
CSV_PATH = os.path.join(BASE_DIR, 'model', 'food_nutrition.csv')

def load_nutrition_csv():
    nutrition = {}
    if not os.path.exists(CSV_PATH):
        return nutrition
    with open(CSV_PATH, newline='', encoding='utf-8') as f:
        reader = csv.DictReader(f)
        for row in reader:
            nutrition[row['food_name']] = {
                'calories': float(row['calories']),
                'protein': float(row['protein']),
                'carbs': float(row['carbs']),
                'fat': float(row['fat']),
                'fiber': float(row['fiber']),
                'sugar': float(row['sugar']),
            }
    return nutrition

def predict_food(image_path):
    try:
        if not os.path.exists(MODEL_PATH):
            return {"error": f"Model file not found at {MODEL_PATH}"}
        
        # Load model
        model = tf.keras.models.load_model(MODEL_PATH)
        
        # Load nutrition data to get class names (keys from the CSV)
        nutrition_data = load_nutrition_csv()
        classes = sorted(nutrition_data.keys())
        
        if not classes:
            return {"error": "No food classes found in CSV"}

        # Preprocess image
        img = Image.open(image_path).convert('RGB').resize((224, 224))
        arr = tf.keras.preprocessing.image.img_to_array(img) / 255.0
        arr = np.expand_dims(arr, 0)
        
        # Predict
        preds = model.predict(arr, verbose=0)[0]
        idx = int(np.argmax(preds))
        confidence = float(preds[idx])
        food_name = classes[idx]
        
        return {
            "food_name": food_name,
            "confidence": confidence,
            "nutrition": nutrition_data.get(food_name, {})
        }
    except Exception as e:
        return {"error": str(e)}

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(json.dumps({"error": "No image path provided"}))
        sys.exit(1)
    
    img_path = sys.argv[1]
    result = predict_food(img_path)
    print(json.dumps(result))
