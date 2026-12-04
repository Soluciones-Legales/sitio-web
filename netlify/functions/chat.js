 // netlify/functions/chat.js

export default async (req, context) => {
  // Solo permitir peticiones POST
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Método no permitido" }), {
      status: 405,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return new Response(
        JSON.stringify({ error: "Falta configurar GEMINI_API_KEY en Netlify." }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }

    const { mode, prompt, area, facts } = await req.json();

    if (!prompt && !facts) {
      return new Response(
        JSON.stringify({ error: "Debes enviar una consulta o hechos del caso." }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    // Configuración de instrucciones del sistema según el modo
    let systemInstruction = "";
    let useSearchGrounding = false;
    let userContent = "";

    if (mode === "memorial") {
      systemInstruction = `Eres un abogado litigante experto en Derecho Boliviano (${area || "General"}).
Redacta memoriales judiciales formales conforme a la legislación vigente en el Estado Plurinacional de Bolivia (CPE, Código Procesal Civil - Ley 439, Código de Procedimiento Penal - Ley 1970 / Ley 1173, Código de las Familias - Ley 603, etc.).
Estructura obligatoria del memorial:
1. Suma o encabezado dirigido a la autoridad competente (Ej: SEÑOR JUEZ PÚBLICO EN LO CIVIL Y COMERCIAL DE TURNO...).
2. Generales de ley (deja campos entre corchetes [ ] para completar datos personales si no se proveen).
3. Relación de hechos clara y cronológica.
4. Fundamentación jurídica citando artículos exactos de la normativa boliviana aplicable.
5. Petitorio concreto, expreso y claro.
6. Otrosíes pertinentes (prueba, domicilio procesal, honorarios según arancel, ciudadanía digital).
7. Lugar, fecha y firma.
Usa un tono técnico, forense y respetuoso.`;

      userContent = `Redacta un memorial del área ${area || "General"} con los siguientes requerimientos y hechos:\n\n${facts || prompt}`;
    } else {
      // Modo búsqueda jurisprudencial (SCP, Autos Supremos, Corte IDH)
      useSearchGrounding = true;
      systemInstruction = `Eres un investigador jurídico especialista en jurisprudencia boliviana e interamericana.
Tu tarea es buscar, analizar y explicar con precisión:
- Sentencias Constitucionales Plurinacionales (SCP) del Tribunal Constitucional Plurinacional de Bolivia (TCP).
- Autos Supremos (AS) del Tribunal Supremo de Justicia de Bolivia (TSJ).
- Sentencias y Opiniones Consultivas de la Corte Interamericana de Derechos Humanos (Corte IDH).

Reglas estrictas:
1. Utiliza SIEMPRE la herramienta de búsqueda en Google para verificar el número de resolución, año, ratio decidendi y enlace oficial o fuente fiable.
2. Si no encuentras una resolución exacta con ese número o tema, indícalo con total transparencia; NUNCA inventes números de SCP ni Autos Supremos.
3. Estructura la respuesta con: Identificación de la Resolución, Hechos relevantes, Ratio Decidendi / Estándar fijado, y Aplicabilidad práctica en Bolivia.`;

      userContent = prompt;
    }

    // Construcción del payload para la API REST de Gemini (modelo gemini-4-hydrogen)
    const payload = {
      system_instruction: {
        parts: [{ text: systemInstruction }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: userContent }],
        },
      ],
      generationConfig: {
        temperature: mode === "memorial" ? 0.3 : 0.1,
        maxOutputTokens: 8192,
      },
    };

    // Activar Grounding con Google Search para jurisprudencia
    if (useSearchGrounding) {
      payload.tools = [{ google_search: {} }];
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`;

    const geminiResponse = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = await geminiResponse.json();

    if (!geminiResponse.ok) {
      return new Response(
        JSON.stringify({
          error: data.error?.message || "Error al consultar la API de Gemini",
        }),
        { status: geminiResponse.status, headers: { "Content-Type": "application/json" } }
      );
    }

    const candidate = data.candidates?.[0];
    const text =
      candidate?.content?.parts?.map((p) => p.text).join("") ||
      "No se pudo generar una respuesta.";

    // Extraer fuentes verificables si se usó Google Search Grounding
    const groundingChunks = candidate?.groundingMetadata?.groundingChunks || [];
    const sources = groundingChunks
      .filter((chunk) => chunk.web?.uri)
      .map((chunk) => ({
        title: chunk.web.title || chunk.web.uri,
        url: chunk.web.uri,
      }));

    return new Response(JSON.stringify({ text, sources }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(
      JSON.stringify({ error: "Error interno del servidor: " + error.message }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
};
