import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import { getFirestore, doc, setDoc, getDoc, collection, addDoc, updateDoc, deleteDoc, onSnapshot, getDocs } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

// Global Firebase Config (environment injected)
const firebaseConfig = JSON.parse(__firebase_config);
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const appId = typeof __app_id !== 'undefined' ? __app_id : 'networking-connections-workshop';

// State management
let users = [];
let manualConnections = [];
let similarityThreshold = 4;
let selectedNodeId = null;
let dragNode = null;
let scale = 1;
let panX = 0;
let panY = 0;
let isPanning = false;
let startPanX = 0;
let startPanY = 0;

let activeGrouping = 'all'; // 'all' or 'q1'..'q6'
let adminModeActive = false;

const questions = [
    {
        id: 'q1',
        text: 'מה העונה המועדפת עלייך?',
        options: [ { value: 'קיץ', icon: 'fa-sun' }, { value: 'חורף', icon: 'fa-snowflake' } ]
    },
    {
        id: 'q2',
        text: 'איך את פותחת את הבוקר שלך?',
        options: [ { value: 'קפה', icon: 'fa-coffee' }, { value: 'תה', icon: 'fa-leaf' } ]
    },
    {
        id: 'q3',
        text: 'באיזה חלק של היממה האנרגיה שלך בשיא?',
        options: [ { value: 'בוקר', icon: 'fa-cloud-sun' }, { value: 'לילה', icon: 'fa-moon' } ]
    },
    {
        id: 'q4',
        text: 'לאיזו העדפה מתוקה את מתחברת יותר?',
        options: [ { value: 'שוקולד', icon: 'fa-cookie-bite' }, { value: 'מלוח', icon: 'fa-cheese' } ]
    },
    {
        id: 'q5',
        text: 'איזו חיית מחמד אהובה עלייך יותר?',
        options: [ { value: 'כלב', icon: 'fa-dog' }, { value: 'חתול', icon: 'fa-cat' } ]
    },
    {
        id: 'q6',
        text: 'מהו סגנון קבלת ההחלטות וקידום המשימות שלך?',
        options: [ { value: 'ספונטני', icon: 'fa-wand-magic-sparkles' }, { value: 'תכנון', icon: 'fa-calendar-check' } ]
    }
];

// Core Auth Init (RULE 3)
const initAuth = async () => {
    try {
        if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
            await signInWithCustomToken(auth, __initial_auth_token);
        } else {
            await signInAnonymously(auth);
        }
    } catch (err) {
        console.error("Auth failed:", err);
    }
};

// Firebase Auth state observer
onAuthStateChanged(auth, (user) => {
    if (user) {
        document.getElementById('loading-screen').classList.add('hidden');
        setupFirestoreRealtimeSync();
    }
});

initAuth();

// Setup real-time cloud data listeners (RULE 1 & 2)
function setupFirestoreRealtimeSync() {
    if (!auth.currentUser) return;

    // 1. Listen to Participant updates
    const participantsCollectionRef = collection(db, 'artifacts', appId, 'public', 'data', 'participants');
    onSnapshot(participantsCollectionRef, (snapshot) => {
        const fetchedUsers = [];
        snapshot.forEach((doc) => {
            const data = doc.data();
            fetchedUsers.push({
                id: doc.id,
                name: data.name,
                authority: data.authority,
                answers: data.answers
            });
        });
        
        syncParticipantNodes(fetchedUsers);
        updateUIAfterChange();
    }, (error) => {
        console.error("Participants snapshot error:", error);
    });

    // 2. Listen to Manual connection updates
    const connectionsCollectionRef = collection(db, 'artifacts', appId, 'public', 'data', 'connections');
    onSnapshot(connectionsCollectionRef, (snapshot) => {
        const fetchedConns = [];
        snapshot.forEach((doc) => {
            const data = doc.data();
            fetchedConns.push({
                id: doc.id,
                id1: data.id1,
                id2: data.id2,
                notes: data.notes
            });
        });
        manualConnections = fetchedConns;
        updateUIAfterChange();
    }, (error) => {
        console.error("Connections snapshot error:", error);
    });
}

// Keep local node coordinates stable when syncing from Firestore updates
function syncParticipantNodes(updatedList) {
    const width = canvas.width || 800;
    const height = canvas.height || 600;

    const existingMap = new Map(users.map(u => [u.id, u]));
    const newUsers = [];

    updatedList.forEach(item => {
        if (existingMap.has(item.id)) {
            const existingNode = existingMap.get(item.id);
            existingNode.name = item.name;
            existingNode.authority = item.authority;
            existingNode.answers = item.answers;
            newUsers.push(existingNode);
        } else {
            const angle = Math.random() * Math.PI * 2;
            const radius = Math.min(width, height) * 0.28;
            newUsers.push({
                id: item.id,
                name: item.name,
                authority: item.authority,
                answers: item.answers,
                x: width / 2 + Math.cos(angle) * radius,
                y: height / 2 + Math.sin(angle) * radius,
                vx: 0,
                vy: 0,
                radius: 20
            });
        }
    });

    users = newUsers;
}

// Toggle admin panel
window.toggleAdminMode = function() {
    adminModeActive = !adminModeActive;
    const adminPanel = document.getElementById('panel-admin');
    const adminTable = document.getElementById('participants-table-container');
    const adminBtn = document.getElementById('admin-toggle-btn');

    if (adminModeActive) {
        adminPanel.classList.remove('hidden');
        adminTable.classList.remove('hidden');
        adminBtn.className = "px-3.5 py-1.5 bg-fuchsia-900 text-white rounded-xl text-xs font-bold transition-all border border-fuchsia-750";
        adminBtn.innerHTML = '<i class="fa-solid fa-lock ml-1.5"></i>סגור מצב מנהלת';
    } else {
        adminPanel.classList.add('hidden');
        adminTable.classList.add('hidden');
        adminBtn.className = "px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-xl text-xs font-bold transition-all border border-slate-700";
        adminBtn.innerHTML = '<i class="fa-solid fa-lock-open ml-1.5"></i>הזנת נתונים (מנהלת)';
    }
};

// ADMIN: Add single participant (RULE 3)
window.handleAdminAddSubmit = async function(event) {
    event.preventDefault();
    if (!auth.currentUser) return;

    const name = document.getElementById('admin-name').value.trim();
    const authority = document.getElementById('admin-authority').value.trim();

    if (!name || !authority) {
        showToast("אנא מלאי את כל השדות", false);
        return;
    }

    const answers = {
        q1: document.getElementById('admin-q1').value,
        q2: document.getElementById('admin-q2').value,
        q3: document.getElementById('admin-q3').value,
        q4: document.getElementById('admin-q4').value,
        q5: document.getElementById('admin-q5').value,
        q6: document.getElementById('admin-q6').value
    };

    const randomId = 'user_' + Date.now();
    try {
        await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'participants', randomId), {
            name,
            authority,
            answers,
            timestamp: Date.now()
        });

        document.getElementById('admin-name').value = '';
        document.getElementById('admin-authority').value = '';
        showToast(`המשתתפת ${name} הוספה בהצלחה לענן!`);
    } catch (err) {
        console.error(err);
        showToast("הוספה נכשלה", false);
    }
};

// GUEST: Choose name and load matching report
window.handleUserSelection = function(userId) {
    if (!userId) {
        clearUserSelection();
        return;
    }

    selectedNodeId = userId;
    const activeUser = users.find(u => u.id === userId);
    if (!activeUser) return;

    // Soft pan map camera to selected person
    const canvas = document.getElementById('network-canvas');
    panX = canvas.width / 2 - activeUser.x;
    panY = canvas.height / 2 - activeUser.y;
    scale = 1.15;

    // Open personal dashboard panel
    document.getElementById('panel-welcome').classList.add('hidden');
    document.getElementById('panel-personal-dashboard').classList.remove('hidden');

    document.getElementById('pd-avatar').innerText = activeUser.name.charAt(0);
    document.getElementById('pd-name').innerText = activeUser.name;
    document.getElementById('pd-authority').innerText = activeUser.authority;

    // Answers grid
    const answersGrid = document.getElementById('pd-answers-grid');
    answersGrid.innerHTML = '';
    
    const badgesConfig = [
        { icon: "fa-sun", val: activeUser.answers.q1, label: "עונה", color: "bg-amber-950/60 text-amber-300 border-amber-900/40" },
        { icon: "fa-coffee", val: activeUser.answers.q2, label: "בוקר", color: "bg-slate-800 text-slate-300 border-slate-700" },
        { icon: "fa-clock", val: activeUser.answers.q3, label: "טיפוס", color: "bg-indigo-950/60 text-indigo-300 border-indigo-900/40" },
        { icon: "fa-cookie-bite", val: activeUser.answers.q4, label: "טעם", color: "bg-amber-900/40 text-amber-200 border-amber-800/40" },
        { icon: "fa-dog", val: activeUser.answers.q5, label: "חיה", color: "bg-purple-950/60 text-purple-300 border-purple-900/40" },
        { icon: "fa-calendar-alt", val: activeUser.answers.q6, label: "סגנון", color: "bg-pink-950/60 text-pink-300 border-pink-900/40" }
    ];

    badgesConfig.forEach(item => {
        const card = document.createElement('div');
        card.className = `p-2 rounded-xl border flex items-center gap-1.5 ${item.color}`;
        card.innerHTML = `
            <i class="fa-solid ${item.icon} text-xs"></i>
            <span class="text-[10px] font-bold">${item.val}</span>
        `;
        answersGrid.appendChild(card);
    });

    // Calculate Matches
    const matches = [];
    users.forEach(other => {
        if (other.id === activeUser.id) return;
        const score = getSimilarityScore(activeUser, other);
        matches.push({ user: other, score });
    });

    matches.sort((a,b) => b.score - a.score);
    const matchesContainer = document.getElementById('pd-matches-list');
    matchesContainer.innerHTML = '';

    const topMatches = matches.slice(0, 3);
    if (topMatches.length === 0 || topMatches[0].score === 0) {
        matchesContainer.innerHTML = '<p class="text-xs text-slate-500 italic text-center py-2">אין מספיק משתתפות דומות לחישוב התאמה.</p>';
        return;
    }

    topMatches.forEach((m, idx) => {
        const pct = Math.round((m.score / 6) * 100);
        const commons = [];
        const keys = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6'];
        const labels = ["עונה", "בוקר", "טיפוס", "טעם", "חיה", "סגנון"];
        
        keys.forEach((key, kIdx) => {
            if (activeUser.answers[key] === m.user.answers[key]) {
                commons.push(labels[kIdx]);
            }
        });

        const colors = ["from-amber-500 to-orange-500", "from-emerald-500 to-teal-500", "from-blue-500 to-indigo-500"];
        const badgeColor = colors[idx] || "from-slate-500 to-slate-600";

        const matchDiv = document.createElement('div');
        matchDiv.className = "p-2.5 bg-slate-950/80 border border-slate-850 rounded-xl flex justify-between items-center text-right hover:border-emerald-500/30 transition-colors cursor-pointer";
        matchDiv.onclick = () => selectNode(m.user.id);
        matchDiv.innerHTML = `
            <div class="flex-grow">
                <div class="font-bold text-white text-xs">${m.user.name}</div>
                <div class="text-[9px] text-slate-400">${m.user.authority}</div>
                <div class="text-[9px] text-emerald-400 mt-1">משותף: ${commons.join(', ')}</div>
            </div>
            <span class="inline-block px-2.5 py-1 text-[10px] font-black rounded-lg text-white bg-gradient-to-r ${badgeColor}">
                ${pct}% התאמה
            </span>
        `;
        matchesContainer.appendChild(matchDiv);
    });
};

window.clearUserSelection = function() {
    selectedNodeId = null;
    document.getElementById('user-selector').value = '';
    document.getElementById('panel-welcome').classList.remove('hidden');
    document.getElementById('panel-personal-dashboard').classList.add('hidden');
    closeDrawer();
};

// MAP: Grouping filters
window.setMapGrouping = function(groupType) {
    activeGrouping = groupType;
    
    const btnAll = document.getElementById('btn-map-all');
    const selectQ = document.getElementById('map-question-select');

    if (groupType === 'all') {
        btnAll.className = "px-3 py-1 bg-violet-600 text-white rounded-lg text-xs font-bold transition-all";
        document.getElementById('banner-title').innerText = "מפת התאמה כללית";
        document.getElementById('banner-description').innerText = "הקשרים מחברים בין משתתפות שצברו התאמה גבוהה ביותר בשאלון המשולב.";
    } else {
        btnAll.className = "px-3 py-1 bg-slate-800 text-slate-300 rounded-lg text-xs font-bold transition-all hover:bg-slate-700";
        selectQ.value = groupType;
        
        const qText = questions.find(q => q.id === groupType).text;
        document.getElementById('banner-title').innerText = `התפלגות מקרן: ${qText}`;
        document.getElementById('banner-description').innerText = "המשתתפות מופרדות פיזית לאשכולות בהתאם לתשובתן לשאלה הספציפית הזו!";
    }
    updateUIAfterChange();
};

// ADMIN: Create manual connection link (RULE 3)
window.handleCreateConnection = async function() {
    if (!auth.currentUser) return;
    const id1 = document.getElementById('conn-user-1').value;
    const id2 = document.getElementById('conn-user-2').value;
    const notes = document.getElementById('conn-notes').value.trim();

    if (!id1 || !id2) {
        showToast("אנא בחרי שתי משתתפות לקישור ידני", false);
        return;
    }
    if (id1 === id2) {
        showToast("לא ניתן לקשר משתתפת לעצמה!", false);
        return;
    }
    if (!notes) {
        showToast("אנא הזיני נושא או סיבה לחיבור", false);
        return;
    }

    const exists = manualConnections.some(c => (c.id1 === id1 && c.id2 === id2) || (c.id1 === id2 && c.id2 === id1));
    if (exists) {
        showToast("חיבור זה כבר קיים במערכת", false);
        return;
    }

    const connId = 'conn_' + Date.now();
    try {
        await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'connections', connId), {
            id1,
            id2,
            notes
        });
        document.getElementById('conn-notes').value = '';
        showToast("החיבור הידני המיוחד נוצר ונשמר בענן!");
    } catch (err) {
        console.error(err);
    }
};

// ADMIN: Remove user (RULE 3)
window.removeUser = async function(userId) {
    if (!auth.currentUser) return;
    try {
        await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'participants', userId));
        
        // Clean their custom links
        const toDelete = manualConnections.filter(c => c.id1 === userId || c.id2 === userId);
        for (let c of toDelete) {
            await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'connections', c.id));
        }

        showToast("המשתתפת הוסרה בהצלחה.");
    } catch (err) {
        console.error(err);
    }
};

// ADMIN: Reset Cloud Storage (RULE 3)
window.clearAllData = async function() {
    if (!auth.currentUser) return;
    try {
        const partSnapshot = await getDocs(collection(db, 'artifacts', appId, 'public', 'data', 'participants'));
        partSnapshot.forEach(async (doc) => {
            await deleteDoc(doc.ref);
        });

        const connSnapshot = await getDocs(collection(db, 'artifacts', appId, 'public', 'data', 'connections'));
        connSnapshot.forEach(async (doc) => {
            await deleteDoc(doc.ref);
        });

        showToast("כל המידע נמחק מהשרת והסדנה אותחלה מחדש!");
        clearUserSelection();
    } catch (err) {
        console.error(err);
    }
};

// ADMIN: Generate Demo Users (RULE 3)
window.generateDemoUsers = async function() {
    if (!auth.currentUser) return;
    const israeliNames = [
        "מיכל לוי", "נועה כהן", "טל ישראלי", "יעל שפירא", "עדי אשכנזי", 
        "רוני מזרחי", "אביגיל גרינברג", "קרן מור", "דנה פרידר", "מיה דגן",
        "ניצן קורן", "ענת גל", "אורית שביט", "מאיה ארד", "שרון חסון",
        "גלי דהן", "נורית פרץ", "אסתר חדד", "הילה מלכה", "סלעית אופיר",
        "טליה אברמוב", "רעות בן דוד", "תמר יפה", "רונית אשד", "אפרת שחם",
        "מורן ברק", "קרן סלע", "שירה אורן", "זהר אטיאס", "שירלי חזן",
        "הדס מנור", "מעיין שלם", "ענבל רווה", "מירית אביב", "איילת דור",
        "נטע אלטר", "חגית רון", "נלי גבע", "איריס חרמון", "עפרה תורג'מן"
    ];

    const authorities = [
        "עיריית תל אביב", "עיריית ירושלים", "מועצה אזורית גליל עליון", "עיריית הרצליה", 
        "עיריית חיפה", "עיריית באר שבע", "עיריית רמת גן", "עיריית מודיעין",
        "עיריית נתניה", "עיריית רחובות", "עיריית הוד השרון", "עיריית כפר סבא",
        "מועצה מקומית קדימה-צורן", "עיריית ראשון לציון", "עיריית אשדוד", "עיריית פתח תקווה"
    ];

    const optionSets = {
        q1: ["קיץ", "חורף"],
        q2: ["קפה", "תה"],
        q3: ["בוקר", "לילה"],
        q4: ["שוקולד", "מלוח"],
        q5: ["כלב", "חתול"],
        q6: ["ספונטני", "תכנון"]
    };

    showToast("מייצר 40 משתתפות לדוגמה בענן...", true);

    try {
        for (let i = 0; i < israeliNames.length; i++) {
            const name = israeliNames[i];
            const authority = authorities[Math.floor(Math.random() * authorities.length)];
            const answers = {
                q1: optionSets.q1[Math.floor(Math.random() * 2)],
                q2: optionSets.q2[Math.floor(Math.random() * 2)],
                q3: optionSets.q3[Math.floor(Math.random() * 2)],
                q4: optionSets.q4[Math.floor(Math.random() * 2)],
                q5: optionSets.q5[Math.floor(Math.random() * 2)],
                q6: optionSets.q6[Math.floor(Math.random() * 2)]
            };

            const randomId = 'demo_' + i + '_' + Math.floor(Math.random() * 100);
            await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'participants', randomId), {
                name,
                authority,
                answers,
                timestamp: Date.now()
            });
        }
        showToast("נוצרו בהצלחה 40 משתתפות לדוגמה בענן!");
    } catch (err) {
        console.error(err);
        showToast("שגיאה ביצירת משתתפות דמו", false);
    }
};

// Real-time local state layout updates
function updateUIAfterChange() {
    document.getElementById('header-user-count').innerText = users.length;
    document.getElementById('stats-users-count').innerText = users.length;
    document.getElementById('list-count').innerText = users.length;
    
    // Populate Welcome Select dropdown
    const selector = document.getElementById('user-selector');
    const currentSelected = selector.value;
    
    selector.innerHTML = '<option value="">בחר משתתפת...</option>';
    users.sort((a,b) => a.name.localeCompare(b.name)).forEach(u => {
        const opt = document.createElement('option');
        opt.value = u.id;
        opt.innerText = `${u.name} (${u.authority})`;
        selector.appendChild(opt);
    });

    if (users.some(u => u.id === currentSelected)) {
        selector.value = currentSelected;
    }

    // Calculate connections count
    let connectionCount = manualConnections.length;
    if (activeGrouping === 'all') {
        for (let i = 0; i < users.length; i++) {
            for (let j = i + 1; j < users.length; j++) {
                if (getSimilarityScore(users[i], users[j]) >= similarityThreshold) {
                    connectionCount++;
                }
            }
        }
    } else {
        // Split grouping
        for (let i = 0; i < users.length; i++) {
            for (let j = i + 1; j < users.length; j++) {
                if (users[i].answers && users[j].answers && users[i].answers[activeGrouping] === users[j].answers[activeGrouping]) {
                    connectionCount++;
                }
            }
        }
    }
    document.getElementById('stats-connections-count').innerText = connectionCount;

    const emptyState = document.getElementById('empty-state');
    if (users.length === 0) {
        emptyState.style.opacity = '1';
        emptyState.classList.remove('pointer-events-none');
    } else {
        emptyState.style.opacity = '0';
        emptyState.classList.add('pointer-events-none');
    }

    populateConnectionDropdowns();
    renderParticipantsTable();
}

window.toggleManualConnectionTab = function() {
    const box = document.getElementById('manual-connection-content');
    const icon = document.getElementById('manual-angle-icon');
    if (box.classList.contains('hidden')) {
        box.classList.remove('hidden');
        icon.style.transform = 'rotate(180deg)';
        populateConnectionDropdowns();
    } else {
        box.classList.add('hidden');
        icon.style.transform = 'rotate(0deg)';
    }
};

window.filterParticipantsTable = function() {
    renderParticipantsTable();
};

function renderParticipantsTable() {
    const tbody = document.getElementById('participants-table-body');
    tbody.innerHTML = '';

    const searchValue = document.getElementById('search-participants').value.toLowerCase();
    const filteredUsers = users.filter(u => 
        u.name.toLowerCase().includes(searchValue) || 
        u.authority.toLowerCase().includes(searchValue)
    );

    if (filteredUsers.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="4" class="p-4 text-center text-slate-500 italic">לא נמצאו תוצאות.</td>
            </tr>
        `;
        return;
    }

    filteredUsers.forEach(u => {
        const tr = document.createElement('tr');
        tr.className = "hover:bg-slate-900/40 border-b border-slate-800 transition-colors cursor-pointer";
        tr.onclick = (e) => {
            if (e.target.closest('button')) return;
            selectNode(u.id);
        };
        
        const qIcons = `
            <span class="inline-flex gap-1">
                <span class="px-1.5 py-0.5 rounded bg-slate-800 text-[10px]" title="עונה">${u.answers.q1 || '-'}</span>
                <span class="px-1.5 py-0.5 rounded bg-slate-800 text-[10px]" title="בוקר">${u.answers.q2 || '-'}</span>
                <span class="px-1.5 py-0.5 rounded bg-slate-800 text-[10px]" title="טיפוס יום">${u.answers.q3 || '-'}</span>
                <span class="px-1.5 py-0.5 rounded bg-slate-800 text-[10px]" title="טעם">${u.answers.q4 || '-'}</span>
                <span class="px-1.5 py-0.5 rounded bg-slate-800 text-[10px]" title="חיה">${u.answers.q5 || '-'}</span>
                <span class="px-1.5 py-0.5 rounded bg-slate-800 text-[10px]" title="סגנון">${u.answers.q6 || '-'}</span>
            </span>
        `;

        tr.innerHTML = `
            <td class="p-3 font-semibold text-slate-100">${u.name}</td>
            <td class="p-3 text-slate-300">${u.authority}</td>
            <td class="p-3">${qIcons}</td>
            <td class="p-3 text-center">
                <button onclick="removeUser('${u.id}')" class="px-2.5 py-1 bg-rose-950/40 hover:bg-rose-600 text-rose-300 hover:text-white rounded transition-colors" title="מחק">
                    <i class="fa-solid fa-user-minus"></i>
                </button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

window.selectNode = function(id) {
    selectedNodeId = id;
    const user = users.find(u => u.id === id);
    if (!user) return;

    const canvas = document.getElementById('network-canvas');
    panX = canvas.width / 2 - user.x;
    panY = canvas.height / 2 - user.y;
    scale = 1.1;

    document.getElementById('drawer-name').innerText = user.name;
    document.getElementById('drawer-authority').innerText = user.authority;
    document.getElementById('drawer-avatar').innerText = user.name.charAt(0);

    const answersContainer = document.getElementById('drawer-answers');
    answersContainer.innerHTML = '';
    
    const badgesConfig = [
        { icon: "fa-sun", val: user.answers.q1, color: "bg-amber-950/60 text-amber-300 border-amber-800/50" },
        { icon: "fa-coffee", val: user.answers.q2, color: "bg-slate-800 text-slate-300 border-slate-700" },
        { icon: "fa-clock", val: user.answers.q3, color: "bg-indigo-950/60 text-indigo-300 border-indigo-800/50" },
        { icon: "fa-cookie-bite", val: user.answers.q4, color: "bg-amber-900/40 text-amber-200 border-amber-700/50" },
        { icon: "fa-dog", val: user.answers.q5, color: "bg-purple-950/60 text-purple-300 border-purple-800/50" },
        { icon: "fa-calendar-alt", val: user.answers.q6, color: "bg-pink-950/60 text-pink-300 border-pink-800/50" },
    ];

    badgesConfig.forEach(item => {
        if (item.val) {
            const badge = document.createElement('span');
            badge.className = `inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded border ${item.color}`;
            badge.innerHTML = `<i class="fa-solid ${item.icon} text-[10px]"></i> ${item.val}`;
            answersContainer.appendChild(badge);
        }
    });

    let connectionsCount = 0;
    let perfectMatchesCount = 0;

    users.forEach(other => {
        if (other.id === user.id) return;
        const score = getSimilarityScore(user, other);
        if (score >= similarityThreshold) connectionsCount++;
        if (score === 6) perfectMatchesCount++;
    });

    manualConnections.forEach(c => {
        if (c.id1 === user.id || c.id2 === user.id) connectionsCount++;
    });

    document.getElementById('drawer-conn-count').innerText = connectionsCount;
    document.getElementById('drawer-match-count').innerText = perfectMatchesCount;
    document.getElementById('node-info-drawer').classList.remove('hidden');
};

window.closeDrawer = function() {
    document.getElementById('node-info-drawer').classList.add('hidden');
    selectedNodeId = null;
};

// =====================================================
// CANVAS FORCE DIRECTED GRAPH & ANIMATION PHYSICS
// =====================================================
const canvas = document.getElementById('network-canvas');
const ctx = canvas.getContext('2d');

function resizeCanvas() {
    const rect = canvas.parentElement.getBoundingClientRect();
    canvas.width = rect.width;
    canvas.height = rect.height;
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// Interactive Mouse/Touch Zoom & Pan Drag events
canvas.addEventListener('mousedown', function(e) {
    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const worldX = (mouseX - canvas.width / 2 - panX) / scale + canvas.width / 2;
    const worldY = (mouseY - canvas.height / 2 - panY) / scale + canvas.height / 2;

    let clickedNode = null;
    for (let i = 0; i < users.length; i++) {
        const u = users[i];
        const dist = Math.hypot(worldX - u.x, worldY - u.y);
        if (dist < u.radius + 15) {
            clickedNode = u;
            break;
        }
    }

    if (clickedNode) {
        dragNode = clickedNode;
        selectNode(clickedNode.id);
    } else {
        isPanning = true;
        startPanX = mouseX - panX;
        startPanY = mouseY - panY;
    }
});

canvas.addEventListener('mousemove', function(e) {
    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    if (dragNode) {
        const worldX = (mouseX - canvas.width / 2 - panX) / scale + canvas.width / 2;
        const worldY = (mouseY - canvas.height / 2 - panY) / scale + canvas.height / 2;
        dragNode.x = worldX;
        dragNode.y = worldY;
        dragNode.vx = 0;
        dragNode.vy = 0;
    } else if (isPanning) {
        panX = mouseX - startPanX;
        panY = mouseY - startPanY;
    }
});

window.addEventListener('mouseup', function() {
    dragNode = null;
    isPanning = false;
});

canvas.addEventListener('wheel', function(e) {
    e.preventDefault();
    const zoomSpeed = 0.08;
    if (e.deltaY < 0) scale = Math.min(2.5, scale + zoomSpeed);
    else scale = Math.max(0.4, scale - zoomSpeed);
}, { passive: false });

// Physics Engine Logic (Highly Stabilized & Anti-shaking)
function applyPhysics() {
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;
    
    let attractionStrength = 0.01;
    let centerGravity = 0.005;
    const dampening = 0.8;

    // 1. Center gravity forces
    for (let i = 0; i < users.length; i++) {
        const u = users[i];
        u.vx += (centerX - u.x) * centerGravity;
        u.vy += (centerY - u.y) * centerGravity;
    }

    // 2. Overlap repulsion
    const minDist = 80; 
    for (let i = 0; i < users.length; i++) {
        for (let j = i + 1; j < users.length; j++) {
            const u1 = users[i];
            const u2 = users[j];
            const dx = u2.x - u1.x;
            const dy = u2.y - u1.y;
            let dist = Math.hypot(dx, dy);
            if (dist === 0) dist = 0.1;

            if (dist < minDist) {
                const force = (minDist - dist) * 0.08;
                u1.vx -= (dx / dist) * force;
                u1.vy -= (dy / dist) * force;
                u2.vx += (dx / dist) * force;
                u2.vy += (dy / dist) * force;
            }
        }
    }

    // 3. Dynamic clustering poles (Live question split mode)
    if (activeGrouping !== 'all') {
        const q = questions.find(item => item.id === activeGrouping);
        const optAValue = q.options[0].value;
        const optBValue = q.options[1].value;

        const poleLeftX = canvas.width * 0.25;
        const poleRightX = canvas.width * 0.75;
        const poleY = canvas.height * 0.5;

        users.forEach(u => {
            const ans = u.answers[q.id];
            let targetX = centerX;
            
            if (ans === optAValue) targetX = poleLeftX;
            else if (ans === optBValue) targetX = poleRightX;

            u.vx += (targetX - u.x) * 0.03;
            u.vy += (poleY - u.y) * 0.03;
        });
    }

    // 4. Attraction force in summary mode (Connect matches)
    if (activeGrouping === 'all') {
        for (let i = 0; i < users.length; i++) {
            for (let j = i + 1; j < users.length; j++) {
                const u1 = users[i];
                const u2 = users[j];
                const score = getSimilarityScore(u1, u2);
                
                if (score >= similarityThreshold) {
                    const dx = u2.x - u1.x;
                    const dy = u2.y - u1.y;
                    const dist = Math.hypot(dx, dy);
                    if (dist > 160) {
                        const force = (dist - 160) * attractionStrength;
                        u1.vx += (dx / dist) * force;
                        u1.vy += (dy / dist) * force;
                        u2.vx -= (dx / dist) * force;
                        u2.vy -= (dy / dist) * force;
                    }
                }
            }
        }
    }

    // 5. Apply manual connection spring forces
    manualConnections.forEach(conn => {
        const u1 = users.find(u => u.id === conn.id1);
        const u2 = users.find(u => u.id === conn.id2);
        if (u1 && u2) {
            const dx = u2.x - u1.x;
            const dy = u2.y - u1.y;
            const dist = Math.hypot(dx, dy);
            if (dist > 120) {
                const force = (dist - 120) * 0.02;
                u1.vx += (dx / dist) * force;
                u1.vy += (dy / dist) * force;
                u2.vx -= (dx / dist) * force;
                u2.vy -= (dy / dist) * force;
            }
        }
    });

    // 6. Final velocity limits, damping and dead-zones for complete stability
    const maxSpeed = 1.8;
    for (let i = 0; i < users.length; i++) {
        const u = users[i];
        if (u === dragNode) continue;

        u.vx *= dampening;
        u.vy *= dampening;

        const speed = Math.hypot(u.vx, u.vy);
        if (speed > maxSpeed) {
            u.vx = (u.vx / speed) * maxSpeed;
            u.vy = (u.vy / speed) * maxSpeed;
        }

        if (Math.abs(u.vx) < 0.04) u.vx = 0;
        if (Math.abs(u.vy) < 0.04) u.vy = 0;

        u.x += u.vx;
        u.y += u.vy;

        const padding = 45;
        if (u.x < padding) { u.x = padding; u.vx = 0; }
        if (u.x > canvas.width - padding) { u.x = canvas.width - padding; u.vx = 0; }
        if (u.y < padding) { u.y = padding; u.vy = 0; }
        if (u.y > canvas.height - padding) { u.y = canvas.height - padding; u.vy = 0; }
    }
}

// Draw Lines & Nodes
function drawNetwork() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (users.length === 0) return;

    ctx.save();
    ctx.translate(canvas.width / 2 + panX, canvas.height / 2 + panY);
    ctx.scale(scale, scale);
    ctx.translate(-canvas.width / 2, -canvas.height / 2);

    // 1. DRAW LINES (EDGES)
    if (activeGrouping !== 'all') {
        const q = questions.find(item => item.id === activeGrouping);
        const optAValue = q.options[0].value;

        for (let i = 0; i < users.length; i++) {
            for (let j = i + 1; j < users.length; j++) {
                const u1 = users[i];
                const u2 = users[j];
                
                if (u1.answers && u2.answers && u1.answers[q.id] === u2.answers[q.id]) {
                    ctx.beginPath();
                    ctx.moveTo(u1.x, u1.y);
                    ctx.lineTo(u2.x, u2.y);
                    
                    if (u1.answers[q.id] === optAValue) {
                        ctx.strokeStyle = 'rgba(139, 92, 246, 0.2)';
                    } else {
                        ctx.strokeStyle = 'rgba(236, 72, 153, 0.2)';
                    }
                    ctx.lineWidth = 1.8;
                    ctx.stroke();
                }
            }
        }
    } else {
        for (let i = 0; i < users.length; i++) {
            for (let j = i + 1; j < users.length; j++) {
                const u1 = users[i];
                const u2 = users[j];
                const score = getSimilarityScore(u1, u2);

                if (score >= similarityThreshold) {
                    const isHighlighted = !selectedNodeId || (u1.id === selectedNodeId || u2.id === selectedNodeId);
                    
                    ctx.beginPath();
                    ctx.moveTo(u1.x, u1.y);
                    ctx.lineTo(u2.x, u2.y);
                    
                    if (selectedNodeId) {
                        if (isHighlighted) {
                            ctx.strokeStyle = 'rgba(167, 139, 250, 0.85)';
                            ctx.lineWidth = 2 + (score - similarityThreshold) * 0.7;
                        } else {
                            ctx.strokeStyle = 'rgba(255, 255, 255, 0.02)';
                            ctx.lineWidth = 0.5;
                        }
                    } else {
                        ctx.strokeStyle = `rgba(139, 92, 246, ${0.12 + (score - similarityThreshold) * 0.08})`;
                        ctx.lineWidth = 0.8 + (score - similarityThreshold) * 0.3;
                    }
                    ctx.stroke();
                }
            }
        }

        // Draw manual connections
        manualConnections.forEach(conn => {
            const u1 = users.find(u => u.id === conn.id1);
            const u2 = users.find(u => u.id === conn.id2);
            if (u1 && u2) {
                const isHighlighted = !selectedNodeId || (selectedNodeId === u1.id || selectedNodeId === u2.id);

                ctx.beginPath();
                ctx.moveTo(u1.x, u1.y);
                ctx.lineTo(u2.x, u2.y);
                ctx.strokeStyle = isHighlighted ? '#ec4899' : 'rgba(236, 72, 153, 0.06)';
                ctx.lineWidth = isHighlighted ? 3.5 : 1;
                ctx.stroke();

                if (isHighlighted) {
                    const midX = (u1.x + u2.x) / 2;
                    const midY = (u1.y + u2.y) / 2;
                    ctx.font = 'bold 10px Rubik';
                    ctx.fillStyle = '#f472b6';
                    ctx.fillText(conn.notes, midX, midY - 6);
                }
            }
        });
    }

    // 2. DRAW NODES (PEOPLE)
    users.forEach(u => {
        let isSelected = (u.id === selectedNodeId);
        let isHighlighted = true;
        if (selectedNodeId && activeGrouping === 'all') {
            isHighlighted = (u.id === selectedNodeId) || 
                            (getSimilarityScore(u, users.find(x => x.id === selectedNodeId)) >= similarityThreshold) ||
                            manualConnections.some(c => (c.id1 === selectedNodeId && c.id2 === u.id) || (c.id2 === selectedNodeId && c.id1 === u.id));
        }

        ctx.save();
        ctx.globalAlpha = isHighlighted ? 1.0 : 0.22;

        if (isSelected) {
            ctx.beginPath();
            ctx.arc(u.x, u.y, u.radius + 8, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(236, 72, 153, 0.85)';
            ctx.lineWidth = 2.5;
            ctx.stroke();
        }

        ctx.shadowColor = isSelected ? '#a78bfa' : '#4f46e5';
        ctx.shadowBlur = isSelected ? 18 : 4;

        const grad = ctx.createRadialGradient(u.x - 4, u.y - 4, 2, u.x, u.y, u.radius);
        if (isSelected) {
            grad.addColorStop(0, '#f472b6');
            grad.addColorStop(1, '#db2777');
        } else if (activeGrouping !== 'all') {
            const q = questions.find(item => item.id === activeGrouping);
            if (u.answers && u.answers[q.id] === q.options[0].value) {
                grad.addColorStop(0, '#c084fc');
                grad.addColorStop(1, '#6b21a8');
            } else {
                grad.addColorStop(0, '#f472b6');
                grad.addColorStop(1, '#be185d');
            }
        } else {
            grad.addColorStop(0, '#8b5cf6');
            grad.addColorStop(1, '#4f46e5');
        }

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(u.x, u.y, u.radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(u.x, u.y, u.radius - 3, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = isSelected ? '#ffffff' : '#f1f5f9';
        ctx.font = isSelected ? 'bold 12px Rubik' : '11px Rubik';
        ctx.textAlign = 'center';
        ctx.fillText(u.name, u.x, u.y - u.radius - 12);

        ctx.fillStyle = isSelected ? '#f472b6' : '#c084fc';
        ctx.font = '9px Rubik';
        ctx.fillText(u.authority, u.x, u.y + u.radius + 14);

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 10px Rubik';
        ctx.textBaseline = 'middle';
        ctx.fillText(u.name.charAt(0), u.x, u.y + 0.5);

        ctx.restore();
    });

    ctx.restore();
}

// Animation Frame Loop
function tick() {
    applyPhysics();
    drawNetwork();
    requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// Toast Helper
function showToast(message, isSuccess = true) {
    const toast = document.getElementById('custom-toast');
    const toastMsg = document.getElementById('toast-message');
    toastMsg.innerText = message;
    if (isSuccess) {
        toast.className = "absolute top-4 right-4 left-4 bg-emerald-950/90 border border-emerald-500/30 text-emerald-200 px-4 py-3 rounded-xl shadow-lg flex items-center justify-between transition-all duration-300 transform translate-y-0 opacity-100 z-50";
    } else {
        toast.className = "absolute top-4 right-4 left-4 bg-rose-950/90 border border-rose-500/30 text-rose-200 px-4 py-3 rounded-xl shadow-lg flex items-center justify-between transition-all duration-300 transform translate-y-0 opacity-100 z-50";
    }
    setTimeout(hideToast, 4000);
}

function hideToast() {
    const toast = document.getElementById('custom-toast');
    toast.classList.remove('translate-y-0', 'opacity-100');
    toast.classList.add('-translate-y-20', 'opacity-0');
}

function populateConnectionDropdowns() {
    const select1 = document.getElementById('conn-user-1');
    const select2 = document.getElementById('conn-user-2');
    const val1 = select1.value;
    const val2 = select2.value;

    select1.innerHTML = '<option value="">בחר משתתפת...</option>';
    select2.innerHTML = '<option value="">בחר משתתפת...</option>';

    users.sort((a,b) => a.name.localeCompare(b.name)).forEach(user => {
        const opt1 = document.createElement('option');
        opt1.value = user.id;
        opt1.innerText = `${user.name} (${user.authority})`;
        select1.appendChild(opt1);

        const opt2 = document.createElement('option');
        opt2.value = user.id;
        opt2.innerText = `${user.name} (${user.authority})`;
        select2.appendChild(opt2);
    });

    if (users.some(u => u.id === val1)) select1.value = val1;
    if (users.some(u => u.id === val2)) select2.value = val2;
}
