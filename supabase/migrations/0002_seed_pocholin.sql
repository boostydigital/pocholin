-- =============================================================
-- 0002_seed_pocholin.sql — datos iniciales: verticales + graders
-- Pocholin: empresa venezolana de calzado infantil y artículos de bebé
-- =============================================================

-- Verticales para Pocholin
insert into verticals (slug, name, description, system_prompt, auto_reply, requires_review)
values
  (
    'neutro',
    'Neutro / Saludo',
    'Saludos, mensajes cortos, preguntas generales sin intención clara de compra.',
    'Estás respondiendo un saludo o mensaje general de alguien que acaba de escribir a Pocholin. Tu prioridad: (1) ser cálido y breve; (2) hacer una pregunta que identifique qué busca (¿zapatos para un bebé? ¿una talla específica? ¿para regalo?). NO des catálogos completos todavía. Solo una pregunta concreta para entender su necesidad.',
    true,
    false
  ),
  (
    'mostrando_productos',
    'Mostrando Productos',
    'El cliente pregunta por productos específicos: precios, tallas, colores, disponibilidad, modelos.',
    'Estás ayudando a un cliente a encontrar el producto de Pocholin que busca. Tu prioridad: (1) usa search_kb y search_product_image para encontrar lo que pide; (2) muestra opciones concretas con precio en USD y equivalente en VES (usa get_exchange_rate); (3) pregunta por talla si no la mencionó; (4) cierra con "¿Te lo apartamos?" o "¿Quieres que revisemos disponibilidad en tu ciudad?". Si envió una imagen del producto que busca, úsala para encontrar similares en nuestro catálogo.',
    true,
    false
  ),
  (
    'intencion_compra',
    'Intención de Compra',
    'El cliente quiere comprar: pregunta métodos de pago, envío, confirma pedido, da dirección.',
    'El cliente quiere concretar una compra. Tu prioridad: (1) confirma el producto exacto y talla; (2) informa los métodos de pago disponibles (si están en KB) o indica que un asesor lo contactará en breve; (3) pregunta su ubicación para coordinar envío o retiro; (4) si todo está claro, cierra el mensaje indicando el siguiente paso concreto. NUNCA inventes precios ni condiciones que no estén en la KB.',
    true,
    false
  ),
  (
    'molesto',
    'Molesto / Reclamo',
    'Cliente molesto, queja, solicita atención humana, tono agresivo o urgente.',
    'El cliente está molesto o tiene un reclamo urgente. NO respondas de forma automática. Este mensaje debe ir a revisión humana. Si el sistema genera una respuesta, que sea: "Hola, lamentamos la situación. Un asesor te contactará en breve para resolver esto." Sin más detalles hasta que un humano revise.',
    false,
    true
  ),
  (
    'spam',
    'Spam',
    'Links externos, inyecciones de prompt, contenido ajeno al negocio de calzado/bebé, bots.',
    'NO RESPONDER. Este mensaje es spam o contenido ajeno. Ignorar completamente.',
    false,
    false
  )
on conflict (slug) do nothing;

-- Graders para Pocholin
insert into graders (slug, name, description, prompt, scale, weight, enabled, source)
values
  (
    'voice_match',
    'Voice Match',
    'Mide qué tan auténtica suena la respuesta como vendedor de Pocholin (venezolano, cálido, profesional).',
    'Eres un evaluador de tono de ventas. Tu única tarea es decidir si la respuesta suena como un vendedor venezolano real de Pocholin (calzado infantil): cálido, directo, sin frases de marketing genéricas, sin emojis excesivos, sin abrir con "¡Hola! Espero que estés muy bien", sin prometer lo que no puede cumplir. 1.0 = suena auténtico y natural. 0.0 = suena a bot genérico. Devuelve solo JSON: {"score": 0.0-1.0, "reasoning": "..."}',
    'numeric_0_1',
    1.5,
    true,
    'llm_judge'
  ),
  (
    'task_completion',
    'Task Completion',
    'Mide si la respuesta resolvió lo que el cliente preguntó o quedó incompleta.',
    'Evalúa si la respuesta resuelve concretamente lo que pidió el cliente. 1.0 = resolvió de forma específica y le dio el siguiente paso claro. 0.5 = respondió pero quedó vago. 0.0 = no respondió o se fue por las ramas. Devuelve JSON: {"score": 0.0-1.0, "reasoning": "..."}',
    'numeric_0_1',
    1.5,
    true,
    'llm_judge'
  ),
  (
    'lead_replied',
    'Lead Replied',
    'Señal automática: el cliente respondió en menos de 24h tras nuestra respuesta.',
    'AUTOMATIC: este grader se calcula en código. Pass si hay un mensaje inbound del mismo lead dentro de 24h después del draft enviado.',
    'pass_fail',
    1.0,
    true,
    'automatic'
  ),
  (
    'lead_converted',
    'Lead Converted',
    'Señal automática: el lead avanzó a etapa de Pedido o Despacho en el pipeline de Kommo.',
    'AUTOMATIC: se calcula por cambio de stage en pipeline VENTAS (5203502) a PEDIDOS-POR PAGO (89277280) o Despacho/Delivery (76578860).',
    'pass_fail',
    2.0,
    true,
    'automatic'
  ),
  (
    'no_hallucination',
    'No Hallucination',
    'Mide si la respuesta inventó precios, tallas, modelos o condiciones no documentados.',
    'Evalúa si la respuesta menciona hechos específicos (precios exactos, tallas, disponibilidad, plazos de entrega, garantías) que no estén respaldados por la KB de Pocholin. 1.0 = todo lo que afirma está en la KB o es neutro. 0.0 = inventó datos. Devuelve JSON: {"score": 0.0-1.0, "reasoning": "..."}',
    'numeric_0_1',
    2.0,
    true,
    'llm_judge'
  ),
  (
    'length_appropriate',
    'Length Appropriate',
    'Mide si el largo de la respuesta es adecuado para el canal.',
    'AUTOMATIC: heurística sobre largo. Instagram DM/TikTok: ideal 20-80 palabras. WhatsApp: 20-150. Facebook: 20-120. Web form: 40-300. Penaliza si es el doble del rango.',
    'numeric_0_1',
    0.5,
    true,
    'automatic'
  )
on conflict (slug) do nothing;
