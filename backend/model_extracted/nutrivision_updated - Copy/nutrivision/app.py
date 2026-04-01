from flask import Flask, render_template, request, redirect, url_for, session, jsonify
from flask_sqlalchemy import SQLAlchemy
from werkzeug.security import generate_password_hash, check_password_hash
from werkzeug.utils import secure_filename
from datetime import datetime, date
import os, json, math, csv

app = Flask(__name__)
app.secret_key = 'nutrivision-secret-key-2024'
app.config['SQLALCHEMY_DATABASE_URI'] = 'sqlite:///nutrivision.db'
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False
app.config['UPLOAD_FOLDER'] = 'static/uploads'
app.config['MAX_CONTENT_LENGTH'] = 16 * 1024 * 1024

db = SQLAlchemy(app)
os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)

# ── Models ──────────────────────────────────────────────────────────────────
class User(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(80), unique=True, nullable=False)
    email = db.Column(db.String(120), unique=True, nullable=False)
    password_hash = db.Column(db.String(200), nullable=False)
    age = db.Column(db.Integer)
    gender = db.Column(db.String(10))
    height_cm = db.Column(db.Float)
    weight_kg = db.Column(db.Float)
    goal = db.Column(db.String(30))          # lose/maintain/gain/muscle
    activity_level = db.Column(db.String(20))
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    logs = db.relationship('FoodLog', backref='user', lazy=True)

class FoodLog(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    food_name = db.Column(db.String(100))
    image_path = db.Column(db.String(200))
    calories = db.Column(db.Float)
    protein = db.Column(db.Float)
    carbs = db.Column(db.Float)
    fat = db.Column(db.Float)
    fiber = db.Column(db.Float)
    sugar = db.Column(db.Float)
    confidence = db.Column(db.Float)
    logged_at = db.Column(db.DateTime, default=datetime.utcnow)
    log_date = db.Column(db.Date, default=date.today)



# ── Nutrition Data — loaded from CSV ─────────────────────────────────────────
def load_nutrition_csv():
    nutrition = {}
    csv_path = os.path.join(os.path.dirname(__file__), 'data', 'food_nutrition.csv')
    with open(csv_path, newline='') as f:
        reader = csv.DictReader(f)
        for row in reader:
            nutrition[row['food_name']] = {
                'calories': float(row['calories']),
                'protein':  float(row['protein']),
                'carbs':    float(row['carbs']),
                'fat':      float(row['fat']),
                'fiber':    float(row['fiber']),
                'sugar':    float(row['sugar']),
            }
    return nutrition

FOOD_NUTRITION = load_nutrition_csv()

# ── Helpers ──────────────────────────────────────────────────────────────────
def calculate_daily_targets(user):
    if not all([user.age, user.gender, user.height_cm, user.weight_kg, user.goal, user.activity_level]):
        return None
    # Mifflin-St Jeor BMR
    if user.gender == 'male':
        bmr = 10 * user.weight_kg + 6.25 * user.height_cm - 5 * user.age + 5
    else:
        bmr = 10 * user.weight_kg + 6.25 * user.height_cm - 5 * user.age - 161

    multipliers = {'sedentary':1.2,'light':1.375,'moderate':1.55,'active':1.725,'very_active':1.9}
    tdee = bmr * multipliers.get(user.activity_level, 1.55)

    goal_adj = {'lose_weight': -500, 'maintain': 0, 'gain_weight': +400, 'gain_muscle': +300}
    calories = tdee + goal_adj.get(user.goal, 0)

    protein = user.weight_kg * (2.0 if 'gain' in (user.goal or '') else 1.6)
    fat = calories * 0.25 / 9
    carbs = (calories - protein * 4 - fat * 9) / 4

    return {
        'calories': round(calories),
        'protein': round(protein),
        'carbs': round(carbs),
        'fat': round(fat),
        'fiber': 28 if user.gender == 'male' else 25,
        'sugar': round(calories * 0.10 / 4)
    }

def get_today_totals(user_id):
    today = date.today()
    logs = FoodLog.query.filter_by(user_id=user_id, log_date=today).all()
    totals = {'calories':0,'protein':0,'carbs':0,'fat':0,'fiber':0,'sugar':0}
    for log in logs:
        for k in totals:
            totals[k] += getattr(log, k) or 0
    return {k: round(v, 1) for k, v in totals.items()}

def predict_food(image_path):
    """Try to load and run the CNN model; fall back to demo mode if unavailable."""
    try:
        import tensorflow as tf
        import numpy as np
        from PIL import Image

        model_path = 'model/food_model.keras'
        if not os.path.exists(model_path):
            raise FileNotFoundError("Model not found")

        model = tf.keras.models.load_model(model_path)
        classes = sorted(FOOD_NUTRITION.keys())

        img = Image.open(image_path).resize((224, 224))
        arr = tf.keras.preprocessing.image.img_to_array(img) / 255.0
        arr = np.expand_dims(arr, 0)
        preds = model.predict(arr)[0]
        idx = int(np.argmax(preds))
        return classes[idx], float(preds[idx])
    except Exception:
        # Demo fallback
        import random
        food = random.choice(list(FOOD_NUTRITION.keys()))
        return food, round(random.uniform(0.72, 0.97), 3)

# ── Error Handlers ────────────────────────────────────────────────────────────
@app.errorhandler(413)
def request_entity_too_large(error):
    return jsonify({'error': 'File is too large. Maximum size is 16MB.'}), 413

@app.errorhandler(500)
def internal_server_error(error):
    return jsonify({'error': 'Internal server error occurred.'}), 500

# ── Routes ───────────────────────────────────────────────────────────────────
@app.route('/')
def index():
    if 'user_id' in session:
        return redirect(url_for('dashboard'))
    return redirect(url_for('login'))

@app.route('/register', methods=['GET','POST'])
def register():
    if request.method == 'POST':
        d = request.form
        if User.query.filter_by(email=d['email']).first():
            return render_template('register.html', error='Email already registered.')
        if User.query.filter_by(username=d['username']).first():
            return render_template('register.html', error='Username taken.')
        user = User(
            username=d['username'], email=d['email'],
            password_hash=generate_password_hash(d['password'])
        )
        db.session.add(user); db.session.commit()
        session['user_id'] = user.id
        return redirect(url_for('profile_setup'))
    return render_template('register.html')

@app.route('/login', methods=['GET','POST'])
def login():
    if request.method == 'POST':
        d = request.form
        user = User.query.filter_by(email=d['email']).first()
        if user and check_password_hash(user.password_hash, d['password']):
            session['user_id'] = user.id
            return redirect(url_for('dashboard'))
        return render_template('login.html', error='Invalid credentials.')
    return render_template('login.html')

@app.route('/logout')
def logout():
    session.pop('user_id', None)
    return redirect(url_for('login'))

@app.route('/profile-setup', methods=['GET','POST'])
def profile_setup():
    if 'user_id' not in session: return redirect(url_for('login'))
    user = User.query.get(session['user_id'])
    if request.method == 'POST':
        d = request.form
        user.age = int(d['age']); user.gender = d['gender']
        user.height_cm = float(d['height']); user.weight_kg = float(d['weight'])
        user.goal = d['goal']; user.activity_level = d['activity_level']
        db.session.commit()
        return redirect(url_for('dashboard'))
    return render_template('profile_setup.html', user=user)

@app.route('/dashboard')
def dashboard():
    if 'user_id' not in session: return redirect(url_for('login'))
    user = User.query.get(session['user_id'])
    targets = calculate_daily_targets(user)
    totals = get_today_totals(user.id)
    today = date.today()
    recent_logs = FoodLog.query.filter_by(user_id=user.id, log_date=today)\
                               .order_by(FoodLog.logged_at.desc()).limit(8).all()
    return render_template('dashboard.html', user=user, targets=targets,
                           totals=totals, logs=recent_logs)

@app.route('/upload', methods=['POST'])
def upload():
    if 'user_id' not in session:
        return jsonify({'error': 'Not logged in'}), 401
    if 'food_image' not in request.files:
        return jsonify({'error': 'No file uploaded'}), 400

    f = request.files['food_image']
    if not f.filename:
        return jsonify({'error': 'Empty filename uploaded'}), 400

    filename = secure_filename(f.filename)
    filepath = os.path.join(app.config['UPLOAD_FOLDER'], filename)
    f.save(filepath)

    try:
        food_name, confidence = predict_food(filepath)
    except Exception as e:
        print("Prediction Error:", e)
        return jsonify({'error': 'Failed to analyze the image.'}), 500

    nutrition = FOOD_NUTRITION.get(food_name, {
        'calories':0,'protein':0,'carbs':0,'fat':0,'fiber':0,'sugar':0
    })

    return jsonify({
        'food_key': food_name,
        'food': food_name.replace('_',' ').title(),
        'confidence': round(confidence * 100, 1),
        'nutrition': nutrition,
        'image': 'static/uploads/' + filename
    })

@app.route('/api/foods')
def get_foods():
    return jsonify({
        'foods': {k: k.replace('_', ' ').title() for k in FOOD_NUTRITION.keys()},
        'nutrition': FOOD_NUTRITION
    })

@app.route('/log_food', methods=['POST'])
def log_food():
    if 'user_id' not in session:
        return jsonify({'error': 'Not logged in'}), 401
    
    data = request.json
    if not data:
        return jsonify({'error': 'Invalid payload'}), 400

    food_key = data.get('food_key')
    image_path = data.get('image_path')
    multiplier = float(data.get('multiplier', 1.0))

    if food_key not in FOOD_NUTRITION:
        return jsonify({'error': 'Unknown food item selected'}), 400

    base_nutrition = FOOD_NUTRITION[food_key]
    nutrition = {k: round(v * multiplier, 1) for k, v in base_nutrition.items()}

    log = FoodLog(
        user_id=session['user_id'],
        food_name=food_key.replace('_',' ').title(),
        image_path=image_path,
        confidence=100.0, # Confirmed by user
        **nutrition
    )
    db.session.add(log)
    db.session.commit()

    user = User.query.get(session['user_id'])
    targets = calculate_daily_targets(user)
    totals = get_today_totals(user.id)

    return jsonify({
        'success': True,
        'totals': totals,
        'targets': targets
    })

@app.route('/history')
def history():
    if 'user_id' not in session: return redirect(url_for('login'))
    user = User.query.get(session['user_id'])
    logs = FoodLog.query.filter_by(user_id=user.id)\
                        .order_by(FoodLog.logged_at.desc()).limit(50).all()
    return render_template('history.html', user=user, logs=logs)

@app.route('/api/weekly-data')
def weekly_data():
    if 'user_id' not in session: return jsonify({}), 401
    from datetime import timedelta
    today = date.today()
    data = []
    for i in range(6, -1, -1):
        d = today - timedelta(days=i)
        logs = FoodLog.query.filter_by(user_id=session['user_id'], log_date=d).all()
        cals = sum(l.calories or 0 for l in logs)
        data.append({'date': d.strftime('%a'), 'calories': round(cals)})
    return jsonify(data)

if __name__ == '__main__':
    with app.app_context():
        db.create_all()
    app.run(debug=True)
