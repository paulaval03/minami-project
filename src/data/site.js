/* =====================================================================
   MINAMI PROJECT — DATOS DE LA WEB
   Todo lo que se edita a menudo está aquí: precios, niveles abiertos,
   enlaces de pago, masterclass y preguntas frecuentes.
   ===================================================================== */

/* Dominio definitivo (para el sitemap, hreflang y enlaces canónicos) */
export const SITE_URL = "https://minami-project.com";

export const CONFIG = {
  // Precios fijos, en euros al mes
  prices: {
    es_course: 60,   // Curso de español (A1–A2, B1.1)
    ja_course: 50,   // Curso de japonés N5
    priv4: 50,       // Clases privadas de español: 4 al mes
    priv8: 95        // Clases privadas de español: 8 al mes
  },
  founder: {
    enabled: true, seats: "10",
    // Precio fundador de las privadas por separado (ni el curso ni las privadas sumadas a un curso tienen descuento). Códigos promocionales de Stripe:
    // la web los añade solos al enlace de pago; en Stripe, cada código limitado a 10 usos.
    prices: { 4: 40, 8: 80 },
    codes: { 4: "FUNDADOR4", 8: "FUNDADOR8" }
  },

  // Formularios: pega aquí el endpoint de Formspree o Tally (POST).
  // Vacío = el formulario funciona en modo prueba y no envía nada.
  forms: {
    contact: "https://formspree.io/f/moewvqar",
    masterclass: "https://formspree.io/f/xgayvewq",
    newsletter: "https://formspree.io/f/xpprwzae"
  },

  email: "hola@minami-project.com",
  whatsapp: "",            // p. ej. "34600000000" (vacío = no se muestra)

  /* Enlace de inicio de sesión del portal de cliente de Stripe
     (Stripe → Configuración → Portal de cliente → «Enlace de inicio de sesión»).
     Vacío = el área de alumnos no muestra el botón de suscripción y facturas. */
  stripePortal: "https://billing.stripe.com/p/login/dRmfZj78g2CFfZT63sd7q00",
  // Estadísticas de visitas de Cloudflare (sin cookies). Pega aquí el token del sitio:
  // Cloudflare → Analytics & Logs → Web Analytics → tu sitio → Manage site → JS snippet → el valor de "token".
  // Vacío = desactivado. Solo se carga en la web pública, no en el área de alumnos ni en el panel.
  cfAnalytics: "4371fdda56514d20813b4e9517bac0e8",

  /* IDs de precio de Stripe (Catálogo de productos → producto → precio).
     Sirven para que, si se cambia una suscripción en Stripe, el panel se actualice solo.
     Si creas un precio nuevo en Stripe, añade aquí su ID. */
  stripePrices: {
    "price_1Uk3R9RtHr3JHqFnKpVyqlZp": { program: "es-a1a2" },
    "price_1Uk3TCRtHr3JHqFnyPrIjJEs": { program: "es-b11" },
    "price_1Uk3ThRtHr3JHqFnydbrB8Hv": { program: "ja-n5" },
    "price_1Uk3UVRtHr3JHqFnxXURaSfU": { pack: 4 },
    "price_1Uk3UyRtHr3JHqFnKzzukUZQ": { pack: 8 }
  },

  /* Stripe Payment Links: un enlace por combinación.
     Clave = "<curso>:<clases privadas>". Vacío = el pago aún no está conectado. */
  paymentLinks: {
    "es-a1a2:0": "https://buy.stripe.com/dRmfZj78g2CFfZT63sd7q00",
    "es-a1a2:4": "https://buy.stripe.com/8x2fZjcsA0ux6pj8bAd7q01",
    "es-a1a2:8": "https://buy.stripe.com/fZu9AVgIQgtv6pj77wd7q02",
    "es-b11:0": "https://buy.stripe.com/aFacN78ckfpr5lffE2d7q03",
    "es-b11:4": "https://buy.stripe.com/28E6oJdwEgtvbJD77wd7q04",
    "es-b11:8": "https://buy.stripe.com/cNi5kFfEM7WZdRL9fEd7q05",
    "ja-n5:0": "https://buy.stripe.com/8x2eVf3W43GJ8xr9fEd7q06",
    "private:4": "https://buy.stripe.com/14A28tdwEeln7tn1Ncd7q07",
    "private:8": "https://buy.stripe.com/5kQbJ364c1yBdRL63sd7q08"
  }
};

/* Qué incluye cada suscripción de curso */
export const INCLUDES = {
  es: {
    format: { es: "Grupo de hasta 6 alumnos; 60 min, dos veces por semana", en: "Group of up to 6 students; 60 min, twice a week" },
    items: {
      es: ["El curso: 8 h al mes", "1 clase de conversación grupal a la semana, de tu nivel", "2 tutorías individuales de 30 min al mes, en las que corregimos tus tareas", "Chat con la profesora"],
      en: ["The course: 8 h a month", "1 group conversation class a week, at your level", "2 one-to-one 30-min tutorials a month, where we correct your homework", "Chat with your teacher"]
    }
  },
  ja: {
    format: { es: "Grupo de hasta 6 alumnos; 60 min, una vez por semana", en: "Group of up to 6 students; 60 min, once a week" },
    items: {
      es: ["El curso: 4 h al mes", "2 tutorías individuales de 30 min al mes, en las que corregimos tus tareas", "Chat con la profesora"],
      en: ["The course: 4 h a month", "2 one-to-one 30-min tutorials a month, where we correct your homework", "Chat with your teacher"]
    }
  }
};

/* Cursos. `soon: true` = «Próximamente»: se ve en los listados, no se puede comprar
   ni seleccionar, y su detalle queda oculto. Quita la marca para abrir el nivel. */
export const PROGRAMS = [
  { id: "es-a1a2", lang: "es", level: "A1–A2", name: "Spanish for Real Life", price: "es_course",
    tag: { es: "Para empezar desde cero o casi", en: "For complete or near beginners" },
    for: { es: "Empiezas de cero o casi y quieres poder usar el español en tu día a día, vivas donde vivas.", en: "You're starting from zero or close to it and want to use Spanish day to day, wherever you live." },
    learn: { es: ["Presentarte y hablar de ti", "Pedir en un restaurante, comprar y moverte", "Preguntar, entender indicaciones y resolver imprevistos", "Mantener una conversación sencilla con gente nueva"],
             en: ["Introduce yourself and talk about your life", "Order in a restaurant, shop and get around", "Ask questions, follow directions and handle the unexpected", "Hold a simple conversation with new people"] } },
  { id: "es-b11", lang: "es", level: "B1.1", name: "From Understanding to Speaking", price: "es_course",
    tag: { es: "«Sé español, pero no sé hablarlo»", en: "“I know Spanish, but I can't speak it”" },
    for: { es: "Entiendes bastante, pero te bloqueas al hablar, traduces mentalmente o te pierdes cuando hablan rápido.", en: "You understand a lot, but you freeze, translate in your head, or get lost when people speak fast." },
    learn: { es: ["Vocabulario para tu vida, no para el libro", "Los tiempos verbales que de verdad se usan", "Entender conversaciones cotidianas sin perderte", "Hablar sin traducir en la cabeza"],
             en: ["Vocabulary for your life, not the textbook", "The verb tenses people actually use", "Follow everyday conversations without getting lost", "Speak without translating in your head"] } },
  { id: "es-b12", lang: "es", level: "B1.2", name: "Speaking with Confidence", price: "es_course", soon: true,
    tag: { es: "La continuación del B1.1", en: "The follow-on from B1.1" },
    for: { es: "Has terminado el B1.1 y quieres seguir ganando soltura antes de dar el salto al B2.", en: "You've finished B1.1 and want to keep building fluency before moving up to B2." },
    learn: { es: ["Temario en preparación"], en: ["Syllabus in preparation"] } },
  { id: "es-b2", lang: "es", level: "B2", name: "Natural Spanish", price: "es_course", soon: true,
    tag: { es: "Fluidez y precisión", en: "Fluency and precision" },
    for: { es: "Ya hablas español y quieres sonar natural en el trabajo, en un debate o en una sobremesa.", en: "You already speak Spanish and want to sound natural at work, in a debate or around the table." },
    learn: { es: ["Corregir errores que se han quedado fijos", "Expresiones coloquiales y cambio de registro", "Español profesional y escritura", "Argumentar y debatir con naturalidad", "Preparación del DELE, si quieres certificarte"],
             en: ["Fix errors that have become habits", "Colloquial expressions and switching register", "Professional Spanish and writing", "Argue and debate naturally", "DELE preparation, if you want a certificate"] } },
  { id: "ja-n5", lang: "ja", level: "N5", name: "Start from Zero", price: "ja_course",
    tag: { es: "Tu puerta de entrada al japonés", en: "Your way into Japanese" },
    for: { es: "Nunca has estudiado japonés, o lo intentaste por tu cuenta y no pasaste de los primeros pasos.", en: "You've never studied Japanese, or tried on your own and didn't get past the first steps." },
    learn: { es: ["Hiragana y katakana, bien aprendidos", "Estructuras básicas para hablar pronto", "Vocabulario y frases para viajar", "Resolver situaciones básicas", "Preparación del examen JLPT N5"],
             en: ["Hiragana and katakana, learned properly", "Core structures to start speaking early", "Vocabulary and phrases for travelling", "Handle basic situations on your own", "Preparation for the JLPT N5 exam"] } },
  { id: "ja-n4", lang: "ja", level: "N4", name: "Beyond the Basics", price: "ja_course", soon: true,
    tag: { es: "Para seguir avanzando", en: "To keep moving forward" },
    for: { es: "Ya lees kana y conoces lo básico. Quieres hablar más, entender más y ganar autonomía.", en: "You read kana and know the basics. You want to speak more, understand more and gain independence." },
    learn: { es: ["Conocer más vocabulario", "Kanji del nivel en contexto", "Más gramática para expresarte mejor", "Tener una conversación básica"],
             en: ["Build more vocabulary", "Level kanji in context", "More grammar to express yourself better", "Hold a basic conversation"] } }
];

/* Clases privadas: solo de español, todos los niveles */
export const PRIVATE = [
  { n: 4, price: "priv4" },
  { n: 8, price: "priv8" }
];

/* Masterclass automáticas. Las sueltas y los cambios se hacen en el panel (Calendario → Masterclass) y mandan sobre esto.
   Aquí: el mismo día y hora cada semana, las 4 primeras del mes (como las clases privadas).
   weeks = tema de la 1.ª, 2.ª, 3.ª y 4.ª semana. skip = días sin masterclass ("2027-04-01"). Hora de España. */
export const MC_SCHEDULE = { day: 3, time: "20:00", minutes: 60, seats: 10, from: "2027-01-13", skip: [],
  weeks: ["mc-es-basic", "mc-es-inter", "mc-es-basic", "mc-ja-n5"] };
export function mcSessions(from, to) {
  const c = MC_SCHEDULE, out = [];
  for (let t = Date.parse((from > c.from ? from : c.from) + "T00:00:00Z"); t <= Date.parse(to + "T00:00:00Z"); t += 864e5) {
    const d = new Date(t), date = d.toISOString().slice(0, 10), week = Math.ceil(d.getUTCDate() / 7);
    if ((d.getUTCDay() || 7) === c.day && week <= 4 && !c.skip.includes(date)) out.push({ date, start: `${date}T${c.time}`, minutes: c.minutes, mc: c.weeks[week - 1] });
  }
  return out;
}

export const MASTERCLASS = [
  { id: "mc-es-basic", lang: "es", scope: "A1–A2",
    title: { es: "Pedir en un restaurante sin señalar la carta", en: "Ordering in a restaurant without pointing at the menu" },
    taught: { es: "En español sencillo, con apoyo en inglés", en: "In simple Spanish, with English support" },
    take: { es: "Sales sabiendo pedir, preguntar por un plato, decir lo que no tomas y pedir la cuenta.", en: "You leave able to order, ask about a dish, say what you don't eat and ask for the bill." } },
  { id: "mc-es-inter", lang: "es", scope: "B1.1",
    title: { es: "Relacionarte en español y desenvolverte como un local", en: "Connecting in Spanish and getting by like a local" },
    taught: { es: "En español", en: "In Spanish" },
    take: { es: "Las expresiones y reacciones que usan los nativos para que dejes de sonar a manual y suenes a persona.", en: "The expressions and reactions native speakers use, so you stop sounding like a textbook." } },
  { id: "mc-ja-n5", lang: "ja", scope: "N5",
    title: { es: "Introducción al kanji y a la caligrafía japonesa", en: "An introduction to kanji and Japanese calligraphy" },
    taught: { es: "En español", en: "In Spanish" },
    take: { es: "Entiendes cómo se construye un kanji, aprendes los primeros y los escribes con el orden de trazos correcto.", en: "You learn how a kanji is built, study your first ones and write them with the correct stroke order." } }
];

export const STEPS = [
  { n: "一", t: { es: "Orientación", en: "Orientation" }, s: { es: "Vemos tu nivel y tu objetivo.", en: "We look at your level and goal." }, l: { es: "Antes de empezar vemos qué nivel tienes y cuál es tu objetivo.", en: "Before starting we look at your level and your goal." } },
  { n: "二", t: { es: "Programa", en: "Programme" }, s: { es: "16 semanas con objetivos.", en: "16 weeks with goals." }, l: { es: "Cada curso dura 16 semanas y tiene objetivos por semana. Sabes qué vas a trabajar y hacia dónde vas.", en: "Each course runs for 16 weeks with weekly goals. You know what you'll work on and where you're heading." } },
  { n: "三", t: { es: "Práctica", en: "Practice" }, s: { es: "Hablas en cada clase.", en: "You speak every class." }, l: { es: "Situaciones reales y ejercicios prácticos, en grupos de hasta 6 para que todos hablen.", en: "Real situations and practical exercises, in groups of up to 6 so everyone speaks." } },
  { n: "四", t: { es: "Conoce tu progreso", en: "Know your progress" }, s: { es: "Corrijo tus tareas una a una.", en: "I correct your work one by one." }, l: { es: "En tus tutorías individuales corrijo tus tareas, así sabes qué dominas y qué toca reforzar.", en: "In your one-to-one tutorials I correct your homework, so you know what you've mastered and what needs work." } },
  { n: "五", t: { es: "Siguiente nivel", en: "Next level" }, s: { es: "El camino continúa.", en: "The path continues." }, l: { es: "Al terminar, el siguiente nivel ya está definido y tu suscripción sigue activa para continuar.", en: "When you finish, the next level is already mapped and your subscription stays active so you can carry on." } }
];

export const FAQ = [
  { q: { es: "¿Las clases son online?", en: "Are classes online?" }, a: { es: "Sí. Todas las clases son en directo por Google Meet.", en: "Yes. All classes are live on Google Meet." } },
  { q: { es: "¿Qué diferencia hay entre un curso y las clases privadas?", en: "What's the difference between a course and private classes?" }, a: { es: "El curso tiene un temario fijo, se hace en grupo reducido y empieza en una fecha concreta. Las clases privadas son solo de español, para cualquier nivel, y el temario se adapta al 100 % a tus objetivos.", en: "A course has a fixed syllabus, runs in a small group and starts on a set date. Private classes are Spanish only, for any level, with a syllabus built entirely around your goals." } },
  { q: { es: "¿Cuántos alumnos hay por grupo?", en: "How many students per group?" }, a: { es: "Hasta 6 personas del mismo nivel. Los cursos empiezan en la fecha prevista aunque haya un solo alumno: no se cancelan por falta de gente.", en: "Up to 6 people at the same level. Courses start on the planned date even with a single student: they are never cancelled for lack of numbers." } },
  { q: { es: "¿Qué incluye la suscripción de un curso?", en: "What does a course subscription include?" }, a: { es: "En español: el curso (8 h al mes), una clase de conversación grupal semanal de tu nivel, dos tutorías individuales de 30 minutos al mes con corrección de tareas y chat con la profesora, por 60 €/mes. En japonés N5: el curso (4 h al mes), dos tutorías de 30 minutos al mes con corrección de tareas y chat, por 50 €/mes.", en: "Spanish: the course (8 h a month), one weekly group conversation class at your level, two one-to-one 30-minute tutorials a month with homework correction, and chat with your teacher, for €60/month. Japanese N5: the course (4 h a month), two 30-minute tutorials a month with homework correction, and chat, for €50/month." } },
  { q: { es: "¿Qué pasa cuando termina el curso?", en: "What happens when the course ends?" }, a: { es: "La suscripción sigue activa: continúas con el siguiente nivel o la cancelas cuando quieras antes de la siguiente renovación. La cancelación surte efecto al final del mes ya pagado.", en: "Your subscription stays active: you carry on with the next level, or cancel any time before the next renewal. Cancellation takes effect at the end of the month you have already paid for." } },
  { q: { es: "¿Cómo sé qué nivel tengo?", en: "How do I know my level?" }, a: { es: "Usa el orientador de nivel de esta web para una primera idea. El nivel se confirma antes de empezar.", en: "Use the level finder on this site for a first idea. Your level is confirmed before you start." }, finder: true },
  { q: { es: "¿Puedo empezar desde cero?", en: "Can I start from zero?" }, a: { es: "Sí, tanto en español (A1) como en japonés (N5).", en: "Yes, in both Spanish (A1) and Japanese (N5)." } },
  { q: { es: "Mi nivel de español aún no tiene curso. ¿Qué hago?", en: "My Spanish level doesn't have a course yet. What can I do?" }, a: { es: "Las clases privadas de español cubren todos los niveles, con un temario adaptado a ti.", en: "Private Spanish classes cover every level, with a syllabus built around you." } },
  { q: { es: "¿En qué idioma son las clases?", en: "What language are classes taught in?" }, a: { es: "Las de español, en español con apoyo en inglés o en japonés cuando hace falta. Las de japonés, en español con cada vez más japonés.", en: "Spanish classes are in Spanish, with English or Japanese support when needed. Japanese classes are in Spanish, with more and more Japanese." } },
  { q: { es: "¿Preparáis el DELE?", en: "Do you prepare for the DELE?" }, a: { es: "Sí, en las clases privadas de español: preparo el DELE si quieres certificar tu nivel.", en: "Yes, in private Spanish classes: I prepare you for the DELE if you want to certify your level." } },
  { q: { es: "¿Preparáis el JLPT?", en: "Do you prepare for the JLPT?" }, a: { es: "Sí, el JLPT N5: el curso de japonés N5 te prepara para ese examen. Por ahora solo preparo ese nivel.", en: "Yes, the JLPT N5: the N5 Japanese course prepares you for that exam. For now it's the only level I prepare for." } },
  { q: { es: "¿Hay clases privadas?", en: "Are there private classes?" }, a: { es: "Sí, de español y para todos los niveles, en clases de 50 minutos: 4 clases al mes por 50 €/mes u 8 clases al mes por 95 €/mes. Puedes contratarlas solas o sumarlas a tu curso de español.", en: "Yes, for Spanish and at every level, in 50-minute classes: 4 classes a month for €50/month or 8 classes a month for €95/month. Take them on their own or add them to your Spanish course." } },
  { q: { es: "¿Hay clases privadas de japonés?", en: "Are there private Japanese classes?" }, a: { es: "No. El japonés se estudia en el curso de grupo N5. Las clases privadas son solo de español.", en: "No. Japanese is taught in the N5 group course. Private classes are Spanish only." } },
  { q: { es: "¿Qué pasa si no puedo asistir a una clase?", en: "What if I miss a class?" }, a: { es: "En el curso, la clase de grupo no se recupera de forma individual, pero tendrás el material y las tareas, y podrás repasarla en tu tutoría. Si hay otro grupo de tu nivel con plaza esa semana, puedes ir a su clase. Las clases privadas y tutorías se pueden cancelar o cambiar sin coste avisando con 24 horas de antelación; con menos, se dan por impartidas.", en: "In a course, a missed group class isn't made up one-to-one, but you'll get the materials and homework and can go over it in your tutorial. If another group at your level has a free place that week, you can join their class. Private classes and tutorials can be cancelled or moved free of charge with 24 hours' notice; with less, they count as taken." } },
  { q: { es: "¿Cuánto dura cada curso?", en: "How long does each course last?" }, a: { es: "16 semanas por nivel.", en: "16 weeks per level." } },
  { q: { es: "¿Cómo se realiza el pago?", en: "How do I pay?" }, a: { es: "Con una suscripción mensual con tarjeta. Si sumas clases privadas a tu curso de español, van en la misma suscripción: un solo cargo al mes, con los dos conceptos en la factura.", en: "Through a monthly card subscription. If you add private classes to your Spanish course, they go on the same subscription: one monthly charge, with both items on the invoice." } },
  { q: { es: "¿Hay clase de prueba?", en: "Is there a trial class?" }, a: { es: "No hago clases de prueba individuales gratuitas. En su lugar puedes venir a la masterclass gratuita de 60 minutos: hay varias al mes, y las próximas fechas están en la página de la masterclass.", en: "I don't offer free one-to-one trial lessons. Instead you can join the free 60-minute masterclass: there are several a month, and the next dates are on the masterclass page." } },
  { q: { es: "¿Qué es la masterclass gratuita?", en: "What is the free masterclass?" }, a: { es: "Una clase real de 60 minutos, en directo y en grupo, con plazas limitadas y un tema útil por sí mismo. Al final explico cómo continúa el aprendizaje en el curso de tu nivel.", en: "A real 60-minute class, live and in a group, with limited places and a topic that's useful in itself. At the end I explain how learning continues in the course for your level." } },
  { q: { es: "¿Y si no puedo asistir a la masterclass?", en: "What if I can't attend the masterclass?" }, a: { es: "La masterclass no se graba. Apúntate a otra fecha: hay varias al mes.", en: "The masterclass isn't recorded. Pick another date: there are several a month." } },
  { q: { es: "¿Puedo cambiar de grupo?", en: "Can I change groups?" }, a: { es: "Sí, a otro grupo del mismo nivel, avisando con al menos una semana de antelación y siempre que haya plaza.", en: "Yes, to another group at the same level, with at least one week's notice and subject to availability." } },
  { q: { es: "¿Hay grupos para adolescentes?", en: "Are there groups for teenagers?" }, a: { es: "En japonés, los grupos se separan por edad: 8–12, 13–15, 16–18 y adultos.", en: "In Japanese, groups are split by age: 8–12, 13–15, 16–18 and adults." } },
  { q: { es: "¿Qué es el precio fundador?", en: "What is the founding price?" }, a: { es: "Un descuento en las clases privadas para las 10 primeras personas que las contraten: 40 € al mes las 4 clases (en vez de 50 €) y 80 € las 8 (en vez de 95 €), mientras mantengan la suscripción. Es para las clases privadas por separado: los cursos, y las privadas sumadas a un curso, no tienen descuento. Se aplica solo al pagar.", en: "A discount on private classes for the first 10 people who sign up for them: €40 a month for 4 classes (instead of €50) and €80 for 8 (instead of €95), for as long as they keep their subscription. It's for private classes on their own: courses, and private classes added to a course, have no discount. It is applied automatically at checkout." } }
];

/* Páginas: URL por idioma, título y descripción. `esOnly` = solo existe en español. */
export const PAGES = {
  inicio:      { es: "",                          en: "",                         title: { es: "MINAMI PROJECT | Academia online de español y japonés", en: "MINAMI PROJECT | Online Spanish & Japanese academy" },
                 desc: { es: "Cursos de español de A1 a B1.1, clases privadas de español para todos los niveles y japonés desde cero con el curso N5. Online, en directo y en grupos de hasta 6.", en: "Spanish courses from A1 to B1.1, private Spanish classes for every level and Japanese from zero with the N5 course. Online, live, in groups of up to 6." },
                 cta: "masterclass" },
  espanol:     { es: "espanol-para-extranjeros",  en: "spanish-lessons-online",   title: { es: "Cursos de español online para extranjeros, A1 a B1 | MINAMI PROJECT", en: "Online Spanish courses for foreigners, A1 to B1 | MINAMI PROJECT" },
                 desc: { es: "Cursos de español online para extranjeros: A1–A2 y B1.1 en grupos de hasta 6, con conversación semanal y tutorías. 60 €/mes.", en: "Online Spanish courses for foreigners: A1–A2 and B1.1 in groups of up to 6, with weekly conversation and tutorials. €60/month." },
                 cta: "masterclass" },
  privadas:    { es: "clases-privadas-espanol",   en: "private-spanish-classes",  title: { es: "Clases privadas de español online, todos los niveles | MINAMI PROJECT", en: "Private online Spanish classes, all levels | MINAMI PROJECT" },
                 desc: { es: "Clases privadas de español online para todos los niveles, con temario 100 % personalizado. 4 clases por 50 €/mes u 8 por 95 €/mes.", en: "Private online Spanish classes for every level, with a fully personalised syllabus. 4 classes for €50/month or 8 for €95/month." },
                 cta: "privateBook" },
  japones:     { es: "aprender-japones-online",   en: "japanese-lessons-online",  title: { es: "Aprender japonés online desde cero, curso N5 | MINAMI PROJECT", en: "Learn Japanese online from zero, N5 course | MINAMI PROJECT" },
                 desc: { es: "Aprende japonés desde cero con el curso N5: grupos de hasta 6, una clase semanal y tutorías con corrección de tareas. 50 €/mes.", en: "Learn Japanese from zero with the N5 course: groups of up to 6, one class a week and tutorials with homework correction. €50/month." },
                 cta: "masterclass" },
  masterclass: { es: "masterclass",               en: "masterclass",              title: { es: "Masterclass gratuita de español y japonés | MINAMI PROJECT", en: "Free Spanish & Japanese masterclass | MINAMI PROJECT" },
                 desc: { es: "Masterclass gratuita de 60 minutos, en directo y con plazas limitadas: español A1–A2, español B1.1 y japonés N5.", en: "Free 60-minute live masterclass with limited places: Spanish A1–A2, Spanish B1.1 and Japanese N5." },
                 cta: "programas" },
  programas:   { es: "precios",                   en: "prices",                   title: { es: "Cursos y precios de español y japonés | MINAMI PROJECT", en: "Spanish & Japanese courses and prices | MINAMI PROJECT" },
                 desc: { es: "Cursos de español A1–A2 y B1.1 (60 €/mes), curso de japonés N5 (50 €/mes) y clases privadas de español (50 o 95 €/mes).", en: "Spanish courses A1–A2 and B1.1 (€60/month), Japanese N5 course (€50/month) and private Spanish classes (€50 or €95/month)." },
                 cta: "book" },
  metodologia: { es: "metodologia",               en: "method",                   title: { es: "Metodología | MINAMI PROJECT", en: "Our method | MINAMI PROJECT" },
                 desc: { es: "Cómo se aprende en MINAMI PROJECT: grupos de hasta 6, práctica y teoría a partes iguales, situaciones reales y tutorías con corrección de tareas.", en: "How you learn at MINAMI PROJECT: groups of up to 6, practice and theory in equal parts, real situations and tutorials with homework correction." },
                 cta: "programas" },
  sobre:       { es: "sobre-minami",              en: "about",                    title: { es: "Sobre MINAMI PROJECT", en: "About MINAMI PROJECT" },
                 desc: { es: "Por qué existe MINAMI PROJECT: idiomas conectados con una vida, un lugar y una cultura. Del sur de España, con la mirada puesta en Japón.", en: "Why MINAMI PROJECT exists: languages connected to a life, a place and a culture. From the south of Spain, looking towards Japan." },
                 cta: "contacto" },
  faq:         { es: "preguntas-frecuentes",      en: "faq",                      title: { es: "Preguntas frecuentes | MINAMI PROJECT", en: "FAQ | MINAMI PROJECT" },
                 desc: { es: "Respuestas sobre cursos, clases privadas, grupos, precios, pagos, niveles y masterclass de MINAMI PROJECT.", en: "Answers about MINAMI PROJECT courses, private classes, groups, prices, payments, levels and masterclasses." },
                 cta: "contacto" },
  contacto:    { es: "contacto",                  en: "contact",                  title: { es: "Reserva y contacto | MINAMI PROJECT", en: "Booking and contact | MINAMI PROJECT" },
                 desc: { es: "Reserva tu plaza en un curso de español o japonés, suma clases privadas o pregúntame lo que necesites. Respuesta en menos de 24 horas.", en: "Book a Spanish or Japanese course, add private classes or ask me anything. Reply within 24 hours." },
                 cta: "masterclass" },
  "aviso-legal": { es: "aviso-legal", en: "legal-notice", title: { es: "Aviso legal | MINAMI PROJECT", en: "Legal notice | MINAMI PROJECT" }, desc: { es: "Aviso legal de MINAMI PROJECT.", en: "MINAMI PROJECT legal notice." }, cta: "contacto" },
  privacidad:  { es: "privacidad", en: "privacy-policy", title: { es: "Política de privacidad | MINAMI PROJECT", en: "Privacy policy | MINAMI PROJECT" }, desc: { es: "Política de privacidad de MINAMI PROJECT.", en: "MINAMI PROJECT privacy policy." }, cta: "contacto" },
  cookies:     { es: "cookies", en: "cookie-policy", title: { es: "Política de cookies | MINAMI PROJECT", en: "Cookie policy | MINAMI PROJECT" }, desc: { es: "Política de cookies de MINAMI PROJECT.", en: "MINAMI PROJECT cookie policy." }, cta: "contacto" },
  condiciones: { es: "condiciones", en: "terms", title: { es: "Condiciones de contratación | MINAMI PROJECT", en: "Terms and conditions | MINAMI PROJECT" }, desc: { es: "Condiciones de contratación de MINAMI PROJECT.", en: "MINAMI PROJECT terms and conditions." }, cta: "contacto" }
};

/* Botón principal de la cabecera según la página */
export const CTAS = {
  masterclass: { to: "masterclass", t: { es: "Masterclass gratuita", en: "Free masterclass" } },
  programas:   { to: "programas",   t: { es: "Ver cursos y precios", en: "See courses and prices" } },
  free:        { to: "masterclass", t: { es: "Probar gratis", en: "Try it free" } },
  book:        { to: "contacto",    t: { es: "Reserva tus clases", en: "Book your classes" }, q: "intent=book" },
  privateBook: { to: "contacto",    t: { es: "Reserva tus clases", en: "Book your classes" }, q: "lang=es&program=private&addon=4&intent=book" },
  contacto:    { to: "contacto",    t: { es: "Habla conmigo", en: "Talk to me" } }
};

/* URL de una página en un idioma (las legales solo existen en español) */
/* Página propia de cada curso abierto (para que Google los encuentre por nivel).
   Al abrir un nivel nuevo, añade aquí su dirección. */
export const COURSE_SLUGS = {
  "es-a1a2": { es: "cursos/espanol-a1-a2", en: "courses/spanish-a1-a2" },
  "es-b11":  { es: "cursos/espanol-b1-1",  en: "courses/spanish-b1-1" },
  "es-b12":  { es: "cursos/espanol-b1-2",  en: "courses/spanish-b1-2" },
  "es-b2":   { es: "cursos/espanol-b2",    en: "courses/spanish-b2" },
  "ja-n5":   { es: "cursos/japones-n5",    en: "courses/japanese-n5" },
  "ja-n4":   { es: "cursos/japones-n4",    en: "courses/japanese-n4" }
};
for (const p of PROGRAMS) {
  if (p.soon || !COURSE_SLUGS[p.id]) continue;
  const ja = p.lang === "ja", price = CONFIG.prices[p.price];
  PAGES["curso-" + p.id] = {
    ...COURSE_SLUGS[p.id], course: p.id, cta: "book",
    title: ja
      ? { es: `Curso de japonés ${p.level} online desde cero · ${p.name} | MINAMI PROJECT`, en: `Online Japanese course ${p.level} from zero · ${p.name} | MINAMI PROJECT` }
      : { es: `Curso de español ${p.level} online · ${p.name} | MINAMI PROJECT`, en: `Online Spanish course ${p.level} · ${p.name} | MINAMI PROJECT` },
    desc: {
      es: `${p.for.es} Grupos de hasta 6, online y en directo, con tutorías y corrección de tareas. ${price} €/mes.`,
      en: `${p.for.en} Groups of up to 6, online and live, with tutorials and homework correction. €${price}/month.`
    }
  };
}

export function pageUrl(key, lang) {
  const p = PAGES[key];
  if (!p) return `/${lang}/`;
  const l = p.esOnly ? "es" : lang;
  const slug = p[l];
  return slug ? `/${l}/${slug}/` : `/${l}/`;
}
