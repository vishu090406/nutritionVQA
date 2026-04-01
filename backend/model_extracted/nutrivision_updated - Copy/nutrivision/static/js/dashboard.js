// ── Upload Logic ────────────────────────────────────────────────────────────
const zone      = document.getElementById('uploadZone');
const fileInput = document.getElementById('foodFile');
const overlay   = document.getElementById('uploadingOverlay');
const resultCard= document.getElementById('resultCard');
const logAnotherBtn = document.getElementById('logAnotherBtn');
const resultFoodSelect = document.getElementById('resultFoodSelect');
const portionMultiplier= document.getElementById('portionMultiplier');
const confirmFoodBtn   = document.getElementById('confirmFoodBtn');

let globalFoods = {};
let currentUploadedImage = '';

// Fetch all foods on load
fetch('/api/foods')
  .then(r => r.json())
  .then(data => {
    globalFoods = data.nutrition || {};
    if (resultFoodSelect) {
      resultFoodSelect.innerHTML = '';
      for (const [key, name] of Object.entries(data.foods)) {
        const opt = document.createElement('option');
        opt.value = key;
        opt.textContent = name;
        resultFoodSelect.appendChild(opt);
      }
    }
  });

if (resultFoodSelect) {
  resultFoodSelect.addEventListener('change', () => updateDisplayedNutrition());
}
if (portionMultiplier) {
  portionMultiplier.addEventListener('input', () => updateDisplayedNutrition());
}

if (confirmFoodBtn) {
  confirmFoodBtn.addEventListener('click', () => {
    const foodKey = resultFoodSelect.value;
    const multi = parseFloat(portionMultiplier.value) || 1.0;
    
    confirmFoodBtn.disabled = true;
    confirmFoodBtn.textContent = 'Logging...';

    fetch('/log_food', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        food_key: foodKey,
        multiplier: multi,
        image_path: currentUploadedImage
      })
    })
    .then(r => r.json())
    .then(data => {
      confirmFoodBtn.disabled = false;
      confirmFoodBtn.textContent = 'Confirm & Log';
      if (data.error) return alert(data.error);

      resultCard.classList.add('hidden');
      zone.style.display = '';
      fileInput.value = '';
      
      // Reload page to reflect new logs naturally
      window.location.reload();
    })
    .catch(() => {
      confirmFoodBtn.disabled = false;
      confirmFoodBtn.textContent = 'Confirm & Log';
      alert('Failed to log food.');
    });
  });
}

if (zone) {
  zone.addEventListener('click', () => fileInput.click());
  zone.addEventListener('dragover',  e => { e.preventDefault(); zone.classList.add('drag-over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
  zone.addEventListener('drop', e => {
    e.preventDefault(); zone.classList.remove('drag-over');
    if (e.dataTransfer.files[0]) uploadFile(e.dataTransfer.files[0]);
  });
  fileInput.addEventListener('change', () => {
    if (fileInput.files[0]) uploadFile(fileInput.files[0]);
  });
}

if (logAnotherBtn) {
  logAnotherBtn.addEventListener('click', () => {
    resultCard.classList.add('hidden');
    zone.style.display = '';
    fileInput.value = '';
  });
}

function uploadFile(file) {
  if (!file.type.startsWith('image/')) return alert('Please upload an image.');
  const formData = new FormData();
  formData.append('food_image', file);

  zone.style.display = 'none';
  overlay.classList.remove('hidden');
  resultCard.classList.add('hidden');

  fetch('/upload', { method: 'POST', body: formData })
    .then(async r => {
      if (!r.ok) {
        let msg = 'Server error occurred.';
        try { const errData = await r.json(); msg = errData.error || msg; } catch(e) {}
        throw new Error(msg);
      }
      return r.json();
    })
    .then(data => {
      overlay.classList.add('hidden');
      if (data.error) { alert(data.error); zone.style.display = ''; return; }
      showResult(data);
    })
    .catch((err) => { 
      overlay.classList.add('hidden'); 
      zone.style.display = ''; 
      alert(err.message || 'Upload failed.'); 
    });
}

function showResult(data) {
  currentUploadedImage = data.image;
  document.getElementById('resultImg').src = '/' + data.image;
  
  if (resultFoodSelect) resultFoodSelect.value = data.food_key;
  if (portionMultiplier) portionMultiplier.value = 1.0;
  
  document.getElementById('resultConfidence').textContent = `Confidence: ${data.confidence}%`;
  document.getElementById('resultBadge').textContent = `${data.confidence}%`;

  updateDisplayedNutrition(data.nutrition);
  resultCard.classList.remove('hidden');
}

function updateDisplayedNutrition(fallbackNutrition) {
  let n = fallbackNutrition;
  const foodKey = resultFoodSelect ? resultFoodSelect.value : null;
  const multi = (portionMultiplier && parseFloat(portionMultiplier.value)) || 1.0;
  
  if (foodKey && globalFoods[foodKey]) {
    n = globalFoods[foodKey];
  }
  if (!n) return;

  const pills = document.getElementById('nutritionPills');
  pills.innerHTML = '';
  const entries = [
    ['🔥', 'Calories', (n.calories * multi).toFixed(1), 'kcal'],
    ['💪', 'Protein',  (n.protein  * multi).toFixed(1), 'g'],
    ['⚡', 'Carbs',    (n.carbs    * multi).toFixed(1), 'g'],
    ['🥑', 'Fat',      (n.fat      * multi).toFixed(1), 'g'],
    ['🌿', 'Fiber',    (n.fiber    * multi).toFixed(1), 'g'],
  ];
  entries.forEach(([icon, label, val, unit]) => {
    const p = document.createElement('div');
    p.className = 'n-pill';
    p.innerHTML = `${icon} <span>${label}</span><strong>${val}${unit}</strong>`;
    pills.appendChild(p);
  });
}

function updateProgress(totals, targets) {
  if (!totals || !targets) return;
  const keys = ['calories','protein','carbs','fat','fiber','sugar'];
  keys.forEach(k => {
    const curr = totals[k] || 0;
    const tgt  = targets[k] || 1;
    const pct  = Math.min(Math.round((curr / tgt) * 100), 100);

    const currEl = document.getElementById('curr-' + k);
    const bar    = document.querySelector(`.progress-card [id="curr-${k}"]`)
                   ?.closest('.progress-card')?.querySelector('.progress-bar');
    const pctEl  = document.querySelector(`.progress-card [id="curr-${k}"]`)
                   ?.closest('.progress-card')?.querySelector('.pc-pct');

    if (currEl) currEl.textContent = curr;
    if (pctEl)  pctEl.textContent  = pct + '%';
    if (bar) {
      bar.classList.remove('warn','full');
      if (pct >= 100) bar.classList.add('full');
      else if (pct >= 75) bar.classList.add('warn');
      setTimeout(() => { bar.style.width = pct + '%'; }, 50);
    }
  });
}

// ── Weekly Chart ─────────────────────────────────────────────────────────────
const ctx = document.getElementById('weeklyChart');
if (ctx) {
  fetch('/api/weekly-data')
    .then(r => r.json())
    .then(data => {
      new Chart(ctx, {
        type: 'bar',
        data: {
          labels: data.map(d => d.date),
          datasets: [{
            label: 'Calories',
            data: data.map(d => d.calories),
            backgroundColor: 'rgba(17, 24, 39, 0.15)',
            borderColor: 'rgba(17, 24, 39, 0.8)',
            borderWidth: 2,
            borderRadius: 8,
            borderSkipped: false,
          }]
        },
        options: {
          responsive: true,
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: '#ffffff',
              borderColor: '#e5e7eb',
              borderWidth: 1,
              titleColor: '#111827',
              bodyColor: '#6b7280',
              callbacks: { label: ctx => `${ctx.raw} kcal` }
            }
          },
          scales: {
            x: { grid: { color: '#f3f4f6' }, ticks: { color: '#6b7280' } },
            y: { grid: { color: '#f3f4f6' }, ticks: { color: '#6b7280' } }
          }
        }
      });
    });
}
