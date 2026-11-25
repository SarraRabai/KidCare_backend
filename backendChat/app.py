# backend/app.py
import json
import requests
import os
import re
import time
import uuid
import base64
from difflib import SequenceMatcher
from flask import Flask, request, jsonify
from flask_cors import CORS
from gradio_client import Client, handle_file

# ------------------------------------------------------------
# CONFIGURATION
# ------------------------------------------------------------
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
GUIDE_JSON_PATH = os.path.join(BASE_DIR, "app_guide_enrichi(2).json")
GOOGLE_API_KEY = "#####" ######

#client_omni = Client("AI-DrivenTesting/OmniParser-v2")

app = Flask(__name__)
CORS(app)

# Sessions en mémoire
sessions = {}

# ============================================================
# FONCTIONS
# ============================================================

def extract_signature(image_path):
    """Appelle OmniParser pour extraire les textes de l'image."""
    try:
        print("⏳ Connexion à OmniParser (réveil du serveur)...")
        # ⭐ On se connecte ICI, uniquement quand on en a besoin
        client_omni = Client("AI-DrivenTesting/OmniParser-v2")
        
        result = client_omni.predict(
            image_input=handle_file(image_path),
            box_threshold=0.05, iou_threshold=0.1,
            use_paddleocr=True, imgsz=640,
            api_name="/process"
        )
        raw = result[1]
        texts = [m for m in re.findall(r"'content': '([^']*)'", raw) if m.strip()]
        return {"texts": texts, "icon_count": raw.count("'type': 'icon'")}
    except Exception as e:
        print(f"❌ extract_signature : {e}")
        return None

def load_guide():
    with open(GUIDE_JSON_PATH, 'r', encoding='utf-8') as f:
        return json.load(f)


def text_similarity(a, b):
    """Calcule le pourcentage de ressemblance entre deux textes (0 à 1)."""
    return SequenceMatcher(None, a.lower(), b.lower()).ratio()


def match_screen_from_signature(query_sig):
    """Compare la signature de l'image avec le JSON (sans rappeler OmniParser)."""
    guide = load_guide()
    if not guide or not query_sig:
        return None, 0
    
    best_match, best_score = None, -1
    
    for page_id, data in guide.items():
        ref_texts = data["signature"]["texts"]
        
        # Si la page de référence n'a pas de textes, on passe
        if not ref_texts:
            continue
            
        matches = 0
        # Pour chaque texte lu par OmniParser
        for q_text in query_sig["texts"]:
            # On regarde s'il ressemble à un texte de la page de référence
            for r_text in ref_texts:
                if text_similarity(q_text, r_text) > 0.6:  # 60% de ressemblance
                    matches += 1
                    break
                    
        # Le score est le pourcentage de textes reconnus
        score = matches / max(len(query_sig["texts"]), 1)
        
        # Bonus d'icônes : si le nombre d'icônes est très proche, on ajoute 0.1
        icon_diff = abs(query_sig["icon_count"] - data["signature"].get("icon_count", 0))
        if icon_diff <= 2:
            score += 0.1
            
        if score > best_score:
            best_score = score
            best_match = page_id
            
    # Seuil de tolérance à 25%
    if best_score > 0.25: 
        return best_match, best_score
    return None, best_score


def ask_gemini(prompt):
    modeles = ["gemini-3.6-flash", "gemini-3.5-flash", "gemini-2.5-flash"]
    for modele in modeles:
        try:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{modele}:generateContent?key={GOOGLE_API_KEY}"
            r = requests.post(url, json={"contents": [{"parts": [{"text": prompt}]}]}, timeout=60)
            res = r.json()
            if "candidates" in res:
                return res["candidates"][0]["content"]["parts"][0]["text"]
        except:
            time.sleep(0.5)
    return "❌ Gemini indisponible."


def generer_plan_global(question, guide):
    """Cherche la réponse dans TOUT le JSON quand l'utilisateur n'envoie pas d'image."""
    
    # 1. On crée un index des actions (Action -> Page)
    index_actions = {}
    for page_id, data in guide.items():
        for action, desc in data.get("actions", {}).items():
            index_actions[action] = {"page": page_id, "description": desc}
            
    # 2. On crée la carte des navigations (Page A --[Bouton]--> Page B)
    graphe = []
    for page_id, data in guide.items():
        for bouton, info in data.get("navigation", {}).items():
            graphe.append(f"{page_id} -> (Bouton: {bouton}) -> {info['vers']}")
    
    # 3. On prépare le prompt pour Gemini
    prompt = f"""Tu es un assistant de support chaleureux qui aide des parents à utiliser l'application de contrôle parental "Orange Kids".

⚠️ RÈGLES ABSOLUES : 
- L'utilisateur est un parent, PAS un développeur. Ne prononce JAMAIS de termes techniques (pas de "screen", "splash", "page HomePageScreen", etc.).
- Traduis les noms de pages en langage naturel (ex: "HomePageScreen" = "l'écran d'accueil", "SplashScreen" = "l'écran d'introduction").
- Si tu ne sais pas sur quelle page se trouve le parent, suppose qu'il est sur l'écran d'accueil ou demande-lui gentiment d'y retourner.

Voici la liste des actions possibles dans l'application (Action -> Page) :
{json.dumps(index_actions, ensure_ascii=False, indent=2)}

Voici la carte de navigation complète de l'application (pour savoir comment aller d'une page à une autre) :
{chr(10).join(graphe)}

La question du parent est : "{question}"

Ta mission :
1. Trouve l'action dans l'index qui correspond le mieux à la demande du parent.
2. Regarde sur quelle page se trouve cette action.
3. Utilise la carte de navigation pour trouver le chemin depuis l'écran d'accueil jusqu'à cette action.
4. Rédige un plan d'action simple, étape par étape, sans aucun mot technique.

Format attendu :
🎯 **Ce que vous allez faire :** [Explication simple]
📍 **Étape 1 :** [Action simple]
➡️ **Étape 2 :** [Action simple]
✅ **C'est fait !** [Petit mot d'encouragement]

Réponds en français, ton amical.
"""
    return ask_gemini(prompt)

# ============================================================
# SESSION
# ============================================================

class SessionGuide:
    def __init__(self, question):
        self.guide = load_guide()
        self.question = question
        self.page = None
        self.etat = "ATTENTE_INFO"
    
    def message_initial(self):
        return (
            f"👋 Bien sûr ! Pour vous guider vers : « {self.question} »\n\n"
            "J'ai besoin de savoir où vous êtes dans l'application.\n\n"
            "📱 Choisissez une option :\n"
            "  1️⃣ Envoyez une capture d'écran\n"
            "  2️⃣ Dites-moi le nom de la page (ex: HomePageScreen)\n"
        )
    
    def repondre(self, texte=None, image_path=None):
        if image_path:
            # ⭐ Appel unique à OmniParser
            sig = extract_signature(image_path)
            page, score = match_screen_from_signature(sig)
            if page:
                self.page = page
                self.etat = "GUIDAGE"
                return f"✅ Page : **{page}** (score {score:.2f})\n\n" + generer_plan(page, self.question, self.guide)
            return f"❌ Page non reconnue (score {score:.2f})."
        
        if texte:
            rep = texte.strip().lower()
            if rep == "aide":
                return "📋 Pages :\n" + "\n".join(f"  • {p}" for p in self.guide.keys())
            if rep in ("accueil", "home"):
                self.page = "HomePageScreen"
                self.etat = "GUIDAGE"
                return generer_plan(self.page, self.question, self.guide)
            
            for pid in self.guide:
                if pid.lower() == rep:
                    self.page = pid
                    self.etat = "GUIDAGE"
                    return generer_plan(pid, self.question, self.guide)
            
            return f'❓ Page « {texte} » introuvable. Tapez "aide".'
        return "⚠️ Envoyez une image ou un nom de page."


# ============================================================
# ROUTES API
# ============================================================

@app.route('/health', methods=['GET'])
def health():
    return jsonify({"status": "ok", "pages": len(load_guide())})


@app.route('/guide', methods=['POST'])
def guide_endpoint():
    # Gestion sécurisée des données (JSON ou FormData)
    if request.is_json:
        data = request.get_json()
        question = (data.get('question') or '').strip()
        session_id = (data.get('session_id') or '').strip()
        image_base64 = data.get('image_base64')
        image_file = None
    else:
        question = (request.form.get('question') or '').strip()
        session_id = (request.form.get('session_id') or '').strip()
        image_file = request.files.get('image')
        image_base64 = None

    if not question:
        return jsonify({"error": "Question manquante"}), 400

    # --- CAS 1 : L'image est envoyée en Base64 ---
    if image_base64:
        # ⭐ Utilisation de os.getcwd() pour être compatible Windows
        path = os.path.join(os.getcwd(), "debug_image.jpg")
        
        try:
            with open(path, "wb") as f:
                f.write(base64.b64decode(image_base64))
            
            print(f"✅ Image sauvegardée : {path}")
            print("🔍 Analyse d'OmniParser...")
            
            # ⭐ On extrait la signature UNE SEULE FOIS
            sig = extract_signature(path) 
            
            if sig:
                print(f"📝 Textes : {sig['texts'][:5]}... | Icônes : {sig['icon_count']}")
                
                # ⭐ On utilise la nouvelle fonction tolérante
                p, score = match_screen_from_signature(sig)
                print(f"🎯 Meilleur score : {score}")
                
                if not p:
                    return jsonify({
                        "type": "error", 
                        "message": f"Page non reconnue (score {score:.2f})."
                    })
                
                plan = generer_plan(p, question, load_guide())
                return jsonify({"type": "final", "page_detectee": p, "score": round(score, 2), "reponse": plan})
            else:
                return jsonify({"type": "error", "message": "Impossible de lire l'image."})
                
        except Exception as e:
            print("Erreur image base64:", e)
            return jsonify({"type": "error", "message": "Erreur lors de l'analyse."})

    # --- CAS 2 : Image envoyée en FormData (Ancienne méthode) ---
    if image_file:
        # ⭐ Correction Windows pour le FormData aussi
        path = os.path.join(os.getcwd(), f"temp_{uuid.uuid4()}.jpg")
        image_file.save(path)
        try:
            sig = extract_signature(path)
            p, score = match_screen_from_signature(sig)
            if not p:
                return jsonify({"type": "error", "message": f"Page non reconnue ({score:.2f})"})
            plan = generer_plan(p, question, load_guide())
            return jsonify({"type": "final", "page_detectee": p, "score": round(score, 2), "reponse": plan})
        finally:
            if os.path.exists(path):
                os.remove(path)

    # --- CAS 3 : Réponse à une session existante (texte seulement) ---
    if session_id and session_id in sessions:
        s = sessions[session_id]
        reponse = s.repondre(texte=question)
        if s.etat == "GUIDAGE":
            del sessions[session_id]
            return jsonify({"type": "final", "reponse": reponse})
        return jsonify({"type": "question", "session_id": session_id, "message": reponse})

       # --- CAS 4 : Nouvelle question sans image ---
    # ⭐ Au lieu de demander la page, on cherche directement la réponse !
    print(f"🧠 Recherche globale pour la question : {question}")
    plan = generer_plan_global(question, load_guide())
    
    # On renvoie directement le plan final
    return jsonify({
        "type": "final", 
        "reponse": plan,
        "page_detectee": "Recherche globale"
    })

if __name__ == '__main__':
    print(f"✅ Guide chargé : {len(load_guide())} pages")
    print("🚀 Serveur démarré sur http://0.0.0.0:5000")
    app.run(host='0.0.0.0', port=5000, debug=True, use_reloader=False)#use_reloader=False Pour eviter le double démarrage