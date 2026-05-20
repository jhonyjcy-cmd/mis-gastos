"""Static i18n vocabulary used by both LLM prompts and validators.
Kept in a dedicated module so prompts, validation, and routes can all
import it without dragging the whole server into scope.
"""

CATEGORIES_BY_LANG: dict[str, list[str]] = {
    "en": ["Food", "Transport", "Shopping", "Entertainment", "Services", "Health", "Education", "Home", "Travel", "Others"],
    "es": ["Comida", "Transporte", "Compras", "Entretenimiento", "Servicios", "Salud", "Educación", "Hogar", "Viajes", "Otros"],
    "fr": ["Alimentation", "Transport", "Achats", "Loisirs", "Services", "Santé", "Éducation", "Maison", "Voyages", "Autres"],
    "de": ["Essen", "Transport", "Einkaufen", "Unterhaltung", "Dienstleistungen", "Gesundheit", "Bildung", "Zuhause", "Reisen", "Sonstiges"],
    "pt": ["Comida", "Transporte", "Compras", "Entretenimento", "Serviços", "Saúde", "Educação", "Casa", "Viagens", "Outros"],
    "it": ["Cibo", "Trasporto", "Shopping", "Intrattenimento", "Servizi", "Salute", "Istruzione", "Casa", "Viaggi", "Altri"],
    "ja": ["食事", "交通", "買い物", "娯楽", "サービス", "健康", "教育", "家庭", "旅行", "その他"],
    "zh": ["餐饮", "交通", "购物", "娱乐", "服务", "健康", "教育", "家居", "旅行", "其他"],
    "ko": ["식사", "교통", "쇼핑", "엔터테인먼트", "서비스", "건강", "교육", "가정", "여행", "기타"],
    "ru": ["Еда", "Транспорт", "Покупки", "Развлечения", "Услуги", "Здоровье", "Образование", "Дом", "Путешествия", "Прочее"],
    "ar": ["طعام", "نقل", "تسوق", "ترفيه", "خدمات", "صحة", "تعليم", "منزل", "سفر", "أخرى"],
}

LANG_FULL_NAME: dict[str, str] = {
    "en": "English", "es": "Spanish", "fr": "French", "de": "German",
    "pt": "Portuguese", "it": "Italian", "ja": "Japanese",
    "zh": "Chinese (Simplified)", "ko": "Korean", "ru": "Russian",
    "ar": "Arabic",
}
