(function () {
  'use strict';

  /* =========================================================
     DATOS PEDAGÓGICOS DEL DOMINIO: SISTEMA DE NOTIFICACIONES
     ========================================================= */
  const UML_SLOTS = [
    {
      id: 'product-interface',
      role: 'Producto (Interfaz)',
      family: 'product',
      hint: 'Define el contrato común enviar() para todos los canales.',
      correctChipId: 'chip-mensaje',
      successWhy:
        '¡Exacto! Mensaje es la interfaz (Producto) que declara el método común enviar(), desacoplando al GestorDeEnvios de los canales concretos.'
    },
    {
      id: 'product-concrete',
      role: 'Producto Concreto',
      family: 'product',
      hint: 'Implementa la lógica real de envío para cada canal.',
      correctChipId: 'chip-concrete-products',
      successWhy:
        '¡Correcto! CorreoElectronico y MensajeSMS son los Productos Concretos que implementan el envío real por SMTP o pasarela SMS.'
    },
    {
      id: 'creator-base',
      role: 'Creador (Clase Base)',
      family: 'creator',
      hint: 'Declara el método fábrica crearMensaje() y orquesta notificar().',
      correctChipId: 'chip-gestor',
      successWhy:
        '¡Muy bien! GestorDeEnvios es el Creador base: define la lógica de negocio (notificar) y delega la creación al método fábrica crearMensaje().'
    },
    {
      id: 'creator-concrete',
      role: 'Creador Concreto',
      family: 'creator',
      hint: 'Sobrescribe crearMensaje() para instanciar un canal específico.',
      correctChipId: 'chip-concrete-creators',
      successWhy:
        '¡Perfecto! FabricaCorreo y FabricaSMS son Creadores Concretos: cada uno decide qué Producto Concreto instanciar en crearMensaje().'
    }
  ];

  const UML_CHIPS = [
    {
      id: 'chip-mensaje',
      label: 'Mensaje',
      tag: '<<interface>>',
      wrongReason:
        'Mensaje no instancia fábricas ni contiene lógica de envío; solo define el contrato común que todos los productos deben cumplir.'
    },
    {
      id: 'chip-concrete-products',
      label: 'CorreoElectronico / MensajeSMS',
      tag: 'class',
      wrongReason:
        'CorreoElectronico y MensajeSMS son implementaciones finales del producto que envían el texto, no clases fábrica ni interfaces base.'
    },
    {
      id: 'chip-gestor',
      label: 'GestorDeEnvios',
      tag: '<<abstract>>',
      wrongReason:
        'GestorDeEnvios actúa como Creador base: declara crearMensaje() y usa el producto, pero no es el Producto ni una fábrica concreta.'
    },
    {
      id: 'chip-concrete-creators',
      label: 'FabricaCorreo / FabricaSMS',
      tag: 'class',
      wrongReason:
        'FabricaCorreo y FabricaSMS son Creadores Concretos encargados de instanciar el mensaje adecuado, no son el Producto en sí.'
    }
  ];

  const OCP_OPTIONS = [
    {
      id: 'ocp-msg-wa',
      title: 'Crear MensajeWhatsApp implements Mensaje',
      desc: 'Nueva clase producto para encapsular la API de WhatsApp.',
      isCorrect: true,
      whyWrong: ''
    },
    {
      id: 'ocp-trap-ifelse',
      title: 'Modificar GestorDeEnvios con un if / else',
      desc: 'Agregar if (tipo == "WA") dentro de la clase base.',
      isCorrect: false,
      whyWrong:
        'Viola el Principio Abierto/Cerrado (OCP): modificar GestorDeEnvios con condicionales acopla la clase base y puede introducir errores en Correo o SMS.'
    },
    {
      id: 'ocp-fab-wa',
      title: 'Crear FabricaWhatsApp extends GestorDeEnvios',
      desc: 'Nueva fábrica concreta que sobrescribe crearMensaje().',
      isCorrect: true,
      whyWrong: ''
    },
    {
      id: 'ocp-trap-sms',
      title: 'Editar MensajeSMS para enviar por WhatsApp',
      desc: 'Reutilizar la clase SMS añadiéndole lógica de WhatsApp.',
      isCorrect: false,
      whyWrong:
        'Viola la Responsabilidad Única (SRP) y rompe código existente: MensajeSMS debe encargarse únicamente de mensajes SMS.'
    },
    {
      id: 'ocp-trap-delete',
      title: 'Eliminar la interfaz Mensaje e instanciar directo',
      desc: 'Evitar abstracciones llamando new WhatsApp() en todos lados.',
      isCorrect: false,
      whyWrong:
        'Sin la interfaz Mensaje pierdes el polimorfismo: el gestor no podría tratar a Correo, SMS y WhatsApp de forma uniforme.'
    }
  ];

  const SNIPPET_CHOICES = [
    {
      id: 'FabricaWhatsApp',
      label: 'FabricaWhatsApp',
      isCorrect: true,
      feedback:
        '¡Exacto! El cliente instancia FabricaWhatsApp y la asigna al tipo abstracto GestorDeEnvios. Al llamar gestor.notificar(...), se ejecutará WhatsApp polimórficamente.'
    },
    {
      id: 'MensajeWhatsApp',
      label: 'MensajeWhatsApp',
      isCorrect: false,
      feedback:
        'Cuidado de tipos: MensajeWhatsApp implementa Mensaje (Producto), no hereda de GestorDeEnvios. El cliente necesita una fábrica, no el producto directo.'
    },
    {
      id: 'GestorDeEnvios',
      label: 'GestorDeEnvios',
      isCorrect: false,
      feedback:
        'GestorDeEnvios es una clase base abstracta; no sabe qué canal concreto crear y no debe instanciarse directamente con new.'
    },
    {
      id: 'FabricaCorreo',
      label: 'FabricaCorreo',
      isCorrect: false,
      feedback:
        'FabricaCorreo compila correctamente porque extiende GestorDeEnvios, pero enviaría un Correo Electrónico en lugar de la alerta por WhatsApp solicitada.'
    }
  ];

  const FACTORIES = {
    correo: {
      id: 'correo',
      factoryName: 'FabricaCorreo',
      productName: 'CorreoElectronico',
      channelLabel: 'Correo Electrónico',
      badge: 'SMTP · Asunto + Cuerpo',
      metaLabel: 'Para: estudiantes@universidad.edu · Asunto: Notificación del Sistema'
    },
    sms: {
      id: 'sms',
      factoryName: 'FabricaSMS',
      productName: 'MensajeSMS',
      channelLabel: 'SMS Móvil',
      badge: 'SMS · 160 caracteres',
      metaLabel: 'Gateway SMS · +593 99 123 4567'
    },
    whatsapp: {
      id: 'whatsapp',
      factoryName: 'FabricaWhatsApp',
      productName: 'MensajeWhatsApp',
      channelLabel: 'WhatsApp API',
      badge: 'Extensión OCP ✓',
      metaLabel: 'WhatsApp Business · Verificado ✓✓'
    }
  };

  /* =========================================================
     ESTADO DE LA APLICACIÓN
     ========================================================= */
  const state = {
    studentName: '',
    currentStep: 0,
    unlockedStep: 1, // Permite ir directo a Reto 1 desde Inicio
    totalAttempts: 0,
    correctAttempts: 0,

    // Reto 1
    shuffledChips: [],
    selectedChipId: null,
    placedSlots: {}, // { slotId: chipId }
    reto1Completed: false,

    // Reto 2
    ocpSelectedIds: new Set(),
    reto2aCompleted: false,
    reto2bCompleted: false,

    // Reto 3
    selectedFactoryKey: 'correo',
    testedFactories: new Set(),
    simTimers: [],

    // QR Modal
    qrInstance: null,
    lastFocusedBeforeModal: null
  };

  /* =========================================================
     UTILIDADES DOM
     ========================================================= */
  const $ = (selector) => document.querySelector(selector);

  function shuffleArray(items) {
    const copy = items.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function showFeedback(element, type, title, message) {
    element.hidden = false;
    element.className = `feedback-box is-${type}`;
    element.innerHTML = '';

    const titleEl = document.createElement('strong');
    titleEl.className = 'feedback-title';
    titleEl.textContent = title;

    const msgEl = document.createElement('p');
    msgEl.textContent = message;

    element.appendChild(titleEl);
    element.appendChild(msgEl);
  }

  function hideFeedback(element) {
    element.hidden = true;
    element.textContent = '';
  }

  function recordAttempt(isCorrect) {
    state.totalAttempts += 1;
    if (isCorrect) {
      state.correctAttempts += 1;
    }
  }

  /* =========================================================
     NAVEGACIÓN Y VISIBILIDAD DEL ESTADO (NIELSEN)
     ========================================================= */
  function updateProgressUI() {
    const progressText = $('#progress-text');
    const progressFill = $('#progress-fill');

    const labels = {
      0: 'Preparación',
      1: 'Reto 1 de 3',
      2: 'Reto 2 de 3',
      3: 'Reto 3 de 3',
      4: '3/3 Completado'
    };

    const completedCount =
      (state.reto1Completed ? 1 : 0) +
      (state.reto2aCompleted && state.reto2bCompleted ? 1 : 0) +
      (state.testedFactories.size > 0 ? 1 : 0);

    const percent = state.currentStep === 4 ? 100 : Math.round((completedCount / 3) * 100);
    progressText.textContent = labels[state.currentStep] || 'En progreso';
    progressFill.style.width = `${percent}%`;

    for (let step = 0; step <= 4; step += 1) {
      const btn = $(`#step-btn-${step}`);
      if (!btn) continue;

      btn.classList.toggle('is-active', state.currentStep === step);

      const isDone =
        (step === 0 && state.currentStep > 0) ||
        (step === 1 && state.reto1Completed) ||
        (step === 2 && state.reto2aCompleted && state.reto2bCompleted) ||
        (step === 3 && state.testedFactories.size > 0) ||
        (step === 4 && state.currentStep === 4);

      btn.classList.toggle('is-done', isDone && state.currentStep !== step);
      btn.disabled = step > state.unlockedStep;
    }
  }

  function goToStep(stepIndex) {
    if (stepIndex > state.unlockedStep) return;

    state.currentStep = stepIndex;
    for (let i = 0; i <= 4; i += 1) {
      const view = $(`#view-${i}`);
      if (!view) continue;
      view.hidden = i !== stepIndex;
    }

    if (stepIndex === 4) {
      renderSummary();
    }

    updateProgressUI();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* =========================================================
     RETO 1: ANATOMÍA UML (DRAG & DROP + TAP-TO-PLACE)
     ========================================================= */
  function initReto1() {
    state.shuffledChips = shuffleArray(UML_CHIPS);
    state.selectedChipId = null;
    state.placedSlots = {};
    state.reto1Completed = false;

    hideFeedback($('#reto1-feedback'));
    $('#reto1-relations').hidden = true;
    renderReto1();
  }

  function renderReto1() {
    const bankEl = $('#uml-chip-bank');
    const slotsEl = $('#uml-slots-grid');
    const statusEl = $('#reto1-status');

    const placedChipIds = new Set(Object.values(state.placedSlots));
    const placedCount = placedChipIds.size;
    statusEl.textContent = `${placedCount} / ${UML_SLOTS.length} ubicadas`;

    // Render Bank
    bankEl.innerHTML = '';
    const remainingChips = state.shuffledChips.filter((c) => !placedChipIds.has(c.id));

    if (remainingChips.length === 0) {
      const emptyNote = document.createElement('p');
      emptyNote.className = 'slot-hint';
      emptyNote.textContent = 'Todas las piezas UML han sido asignadas correctamente.';
      bankEl.appendChild(emptyNote);
    } else {
      remainingChips.forEach((chip) => {
        const chipBtn = document.createElement('button');
        chipBtn.type = 'button';
        chipBtn.className = 'uml-chip';
        chipBtn.draggable = true;
        chipBtn.dataset.chipId = chip.id;
        if (state.selectedChipId === chip.id) {
          chipBtn.classList.add('is-selected');
        }

        const labelSpan = document.createElement('span');
        labelSpan.textContent = chip.label;

        const tagSpan = document.createElement('span');
        tagSpan.className = 'uml-chip-tag';
        tagSpan.textContent = chip.tag;

        chipBtn.appendChild(labelSpan);
        chipBtn.appendChild(tagSpan);

        // Tap-to-select (Mobile & Desktop friendly)
        chipBtn.addEventListener('click', () => {
          state.selectedChipId = state.selectedChipId === chip.id ? null : chip.id;
          renderReto1();
        });

        // Desktop Drag & Drop
        chipBtn.addEventListener('dragstart', (event) => {
          state.selectedChipId = chip.id;
          chipBtn.classList.add('is-dragging');
          if (event.dataTransfer) {
            event.dataTransfer.setData('text/plain', chip.id);
            event.dataTransfer.effectAllowed = 'move';
          }
        });

        chipBtn.addEventListener('dragend', () => {
          chipBtn.classList.remove('is-dragging');
        });

        bankEl.appendChild(chipBtn);
      });
    }

    // Render Slots
    slotsEl.innerHTML = '';
    UML_SLOTS.forEach((slot) => {
      const placedChipId = state.placedSlots[slot.id];
      const placedChip = UML_CHIPS.find((c) => c.id === placedChipId);

      const slotBtn = document.createElement('button');
      slotBtn.type = 'button';
      slotBtn.className = 'uml-slot';
      slotBtn.dataset.slotId = slot.id;
      slotBtn.dataset.family = slot.family;

      if (placedChip) {
        slotBtn.classList.add('is-correct');
        slotBtn.disabled = true;
      } else if (state.selectedChipId) {
        slotBtn.classList.add('is-ready-target');
      }

      const metaDiv = document.createElement('div');
      metaDiv.className = 'slot-meta';

      const roleSpan = document.createElement('span');
      roleSpan.className = 'slot-role';
      roleSpan.textContent = slot.role;

      const familyPill = document.createElement('span');
      familyPill.className = `pill ${slot.family === 'creator' ? 'pill-cyan' : 'pill-emerald'}`;
      familyPill.textContent = slot.family === 'creator' ? 'Creador' : 'Producto';

      metaDiv.appendChild(roleSpan);
      metaDiv.appendChild(familyPill);

      const hintP = document.createElement('p');
      hintP.className = 'slot-hint';
      hintP.textContent = slot.hint;

      const dropzone = document.createElement('div');
      dropzone.className = 'slot-dropzone';

      const dropText = document.createElement('span');
      dropText.textContent = placedChip
        ? placedChip.label
        : state.selectedChipId
          ? 'Toca aquí para colocar la ficha'
          : 'Ranura vacía';

      const dropIcon = document.createElement('span');
      dropIcon.textContent = placedChip ? '✓' : '＋';

      dropzone.appendChild(dropText);
      dropzone.appendChild(dropIcon);

      slotBtn.appendChild(metaDiv);
      slotBtn.appendChild(hintP);
      slotBtn.appendChild(dropzone);

      // Tap-to-place
      slotBtn.addEventListener('click', () => {
        if (placedChip) return;
        if (!state.selectedChipId) {
          showFeedback(
            $('#reto1-feedback'),
            'info',
            'Selecciona una ficha primero',
            'Toca una de las fichas de arriba (o arrástrala en escritorio) para asignarla a esta ranura.'
          );
          return;
        }
        attemptPlaceChip(slot.id, state.selectedChipId, slotBtn);
      });

      // Drag & Drop handlers
      slotBtn.addEventListener('dragover', (event) => {
        if (placedChip) return;
        event.preventDefault();
        slotBtn.classList.add('is-drag-over');
      });

      slotBtn.addEventListener('dragleave', () => {
        slotBtn.classList.remove('is-drag-over');
      });

      slotBtn.addEventListener('drop', (event) => {
        event.preventDefault();
        slotBtn.classList.remove('is-drag-over');
        if (placedChip) return;
        const droppedId =
          (event.dataTransfer && event.dataTransfer.getData('text/plain')) || state.selectedChipId;
        if (droppedId) {
          attemptPlaceChip(slot.id, droppedId, slotBtn);
        }
      });

      slotsEl.appendChild(slotBtn);
    });
  }

  function attemptPlaceChip(slotId, chipId, slotEl) {
    const slot = UML_SLOTS.find((s) => s.id === slotId);
    const chip = UML_CHIPS.find((c) => c.id === chipId);
    if (!slot || !chip) return;

    const feedbackEl = $('#reto1-feedback');

    if (slot.correctChipId === chip.id) {
      recordAttempt(true);
      state.placedSlots[slot.id] = chip.id;
      state.selectedChipId = null;
      showFeedback(feedbackEl, 'success', `✓ ${chip.label} → ${slot.role}`, slot.successWhy);

      const allSolved = UML_SLOTS.every((s) => Boolean(state.placedSlots[s.id]));
      if (allSolved) {
        state.reto1Completed = true;
        state.unlockedStep = Math.max(state.unlockedStep, 2);
        $('#reto1-relations').hidden = false;
      }

      renderReto1();
      updateProgressUI();
    } else {
      recordAttempt(false);
      state.selectedChipId = null;
      renderReto1();

      // Re-trigger shake on the corresponding rendered slot button
      const renderedSlot = $(`.uml-slot[data-slot-id="${slotId}"]`);
      if (renderedSlot) {
        renderedSlot.classList.add('is-wrong');
        setTimeout(() => renderedSlot.classList.remove('is-wrong'), 320);
      } else if (slotEl) {
        slotEl.classList.add('is-wrong');
      }

      showFeedback(
        feedbackEl,
        'error',
        `✕ ${chip.label} no corresponde a "${slot.role}"`,
        chip.wrongReason
      );
    }
  }

  /* =========================================================
     RETO 2: PRINCIPIO ABIERTO / CERRADO (OCP)
     ========================================================= */
  function initReto2() {
    state.ocpSelectedIds.clear();
    state.reto2aCompleted = false;
    state.reto2bCompleted = false;

    $('#reto2-status').textContent = 'Paso A de 2';
    $('#reto2-step-b').hidden = true;
    $('#reto2-complete-cta').hidden = true;
    $('#verify-step2a-btn').disabled = false;
    $('#code-slot-value').textContent = '[ Selecciona abajo ]';
    $('#code-slot-btn').className = 'code-slot-btn';

    hideFeedback($('#reto2a-feedback'));
    hideFeedback($('#reto2b-feedback'));

    renderReto2A();
    renderReto2B();
  }

  function renderReto2A() {
    const grid = $('#ocp-options-grid');
    grid.innerHTML = '';

    OCP_OPTIONS.forEach((opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'option-card';
      btn.disabled = state.reto2aCompleted;

      const isSelected = state.ocpSelectedIds.has(opt.id);
      if (isSelected) {
        btn.classList.add('is-selected');
      }
      if (state.reto2aCompleted && opt.isCorrect) {
        btn.classList.add('is-correct');
      }

      const textWrap = document.createElement('div');
      const titleEl = document.createElement('strong');
      titleEl.className = 'mono';
      titleEl.style.display = 'block';
      titleEl.style.fontSize = '0.9rem';
      titleEl.textContent = opt.title;

      const descEl = document.createElement('span');
      descEl.className = 'slot-hint';
      descEl.textContent = opt.desc;

      textWrap.appendChild(titleEl);
      textWrap.appendChild(descEl);

      const checkBox = document.createElement('span');
      checkBox.className = 'option-check';
      checkBox.textContent = isSelected ? '✓' : '';

      btn.appendChild(textWrap);
      btn.appendChild(checkBox);

      btn.addEventListener('click', () => {
        if (state.reto2aCompleted) return;
        if (state.ocpSelectedIds.has(opt.id)) {
          state.ocpSelectedIds.delete(opt.id);
        } else {
          if (state.ocpSelectedIds.size >= 2) {
            // Reemplaza la selección más antigua para mantener fluidez de 2 opciones
            const first = state.ocpSelectedIds.values().next().value;
            state.ocpSelectedIds.delete(first);
          }
          state.ocpSelectedIds.add(opt.id);
        }
        renderReto2A();
      });

      grid.appendChild(btn);
    });
  }

  function verifyReto2A() {
    const feedbackEl = $('#reto2a-feedback');
    if (state.ocpSelectedIds.size !== 2) {
      showFeedback(
        feedbackEl,
        'info',
        'Falta una selección',
        'Debes seleccionar exactamente 2 clases nuevas para extender el sistema hacia WhatsApp.'
      );
      return;
    }

    const selectedOpts = OCP_OPTIONS.filter((o) => state.ocpSelectedIds.has(o.id));
    const wrongOpt = selectedOpts.find((o) => !o.isCorrect);

    if (wrongOpt) {
      recordAttempt(false);
      showFeedback(
        feedbackEl,
        'error',
        `✕ Trampa detectada: "${wrongOpt.title}"`,
        wrongOpt.whyWrong
      );
      return;
    }

    recordAttempt(true);
    state.reto2aCompleted = true;
    $('#verify-step2a-btn').disabled = true;
    $('#reto2-status').textContent = 'Paso B de 2';
    $('#reto2-step-b').hidden = false;

    showFeedback(
      feedbackEl,
      'success',
      '✓ ¡Principio Abierto/Cerrado respetado!',
      'Creaste el nuevo producto (MensajeWhatsApp) y su fábrica (FabricaWhatsApp) sin editar una sola línea de GestorDeEnvios, CorreoElectronico o MensajeSMS.'
    );

    renderReto2A();
    updateProgressUI();
  }

  function renderReto2B() {
    const grid = $('#snippet-choices-grid');
    grid.innerHTML = '';

    SNIPPET_CHOICES.forEach((choice) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'option-card mono';
      btn.disabled = state.reto2bCompleted;
      btn.textContent = `new ${choice.label}()`;

      if (state.reto2bCompleted && choice.isCorrect) {
        btn.classList.add('is-correct');
      }

      btn.addEventListener('click', () => {
        const slotBtn = $('#code-slot-btn');
        const slotVal = $('#code-slot-value');
        const feedbackEl = $('#reto2b-feedback');

        slotVal.textContent = choice.label;

        if (choice.isCorrect) {
          recordAttempt(true);
          state.reto2bCompleted = true;
          state.unlockedStep = Math.max(state.unlockedStep, 3);
          slotBtn.className = 'code-slot-btn is-correct';
          $('#reto2-status').textContent = '2 / 2 Completado';
          $('#reto2-complete-cta').hidden = false;
          showFeedback(feedbackEl, 'success', '✓ ¡Polimorfismo en el cliente!', choice.feedback);
          renderReto2B();
          updateProgressUI();
        } else {
          recordAttempt(false);
          slotBtn.className = 'code-slot-btn is-wrong';
          showFeedback(
            feedbackEl,
            'error',
            `✕ ${choice.label} no resuelve el requisito`,
            choice.feedback
          );
        }
      });

      grid.appendChild(btn);
    });
  }

  /* =========================================================
     RETO 3: FÁBRICA EN VIVO (SIMULADOR DE POLIMORFISMO)
     ========================================================= */
  function initReto3() {
    clearSimTimers();
    state.selectedFactoryKey = 'correo';
    state.testedFactories.clear();

    $('#preview-empty').hidden = false;
    $('#preview-rendered').hidden = true;
    $('#preview-rendered').innerHTML = '';
    $('#reto3-finish-row').hidden = true;
    resetPipelineNodes();
    renderFactorySelector();
    updatePipelineDescriptions();
  }

  function clearSimTimers() {
    state.simTimers.forEach((id) => clearTimeout(id));
    state.simTimers = [];
  }

  function resetPipelineNodes() {
    $('#node-1').className = 'pipeline-node';
    $('#node-2').className = 'pipeline-node';
    $('#node-3').className = 'pipeline-node';
  }

  function updatePipelineDescriptions() {
    const f = FACTORIES[state.selectedFactoryKey];
    $('#node-2-title').textContent = f.factoryName;
    $('#node-2-desc').innerHTML = '';
    const code1 = document.createElement('code');
    code1.textContent = `new ${f.productName}()`;
    const code2 = document.createElement('code');
    code2.textContent = 'Mensaje';
    $('#node-2-desc').append('Instancia ', code1, ' y lo devuelve como ', code2, '.');

    $('#node-3-desc').textContent = `Ejecuta ${f.productName}.enviar() para emitir la alerta por ${f.channelLabel}.`;
  }

  function renderFactorySelector() {
    const container = $('#factory-selector-grid');
    container.innerHTML = '';

    Object.values(FACTORIES).forEach((factory) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'factory-radio-btn';
      btn.setAttribute('role', 'radio');
      const isSelected = state.selectedFactoryKey === factory.id;
      const isTested = state.testedFactories.has(factory.id);

      btn.setAttribute('aria-checked', String(isSelected));
      if (isSelected) btn.classList.add('is-selected');
      if (isTested) btn.classList.add('is-tested');

      const nameSpan = document.createElement('span');
      nameSpan.textContent = factory.factoryName;

      const tagSpan = document.createElement('span');
      tagSpan.className = 'factory-tag';
      tagSpan.textContent = isTested ? 'Probada ✓' : factory.channelLabel;

      btn.appendChild(nameSpan);
      btn.appendChild(tagSpan);

      btn.addEventListener('click', () => {
        state.selectedFactoryKey = factory.id;
        renderFactorySelector();
        updatePipelineDescriptions();
      });

      container.appendChild(btn);
    });

    $('#reto3-status').textContent = `${state.testedFactories.size} / 3 canales probados`;
  }

  function runPolymorphismSimulation() {
    clearSimTimers();
    resetPipelineNodes();

    const factory = FACTORIES[state.selectedFactoryKey];
    const rawMsg = ($('#sim-message-input').value || '').trim();
    const messageText = rawMsg || 'Alerta: Examen de Modelado de Software hoy a las 08:00.';

    updatePipelineDescriptions();

    const runBtn = $('#run-sim-btn');
    runBtn.disabled = true;

    // Paso 1: GestorDeEnvios invoca crearMensaje()
    $('#node-1').classList.add('is-lit-cyan');

    state.simTimers.push(
      setTimeout(() => {
        // Paso 2: Fábrica concreta instancia el producto
        $('#node-2').classList.add('is-lit-cyan');
      }, 420)
    );

    state.simTimers.push(
      setTimeout(() => {
        // Paso 3: Producto ejecuta enviar() y muestra vista previa realista
        $('#node-3').classList.add('is-lit-emerald');
        renderNotificationPreview(factory, messageText);

        state.testedFactories.add(factory.id);
        state.unlockedStep = 4;
        $('#reto3-finish-row').hidden = false;
        runBtn.disabled = false;

        renderFactorySelector();
        updateProgressUI();
      }, 880)
    );
  }

  function renderNotificationPreview(factory, messageText) {
    $('#preview-empty').hidden = true;
    const container = $('#preview-rendered');
    container.hidden = false;
    container.innerHTML = '';

    const card = document.createElement('div');
    const styleClass =
      factory.id === 'correo'
        ? 'notif-email'
        : factory.id === 'sms'
          ? 'notif-sms'
          : 'notif-whatsapp';
    card.className = `notif-card ${styleClass}`;

    const header = document.createElement('div');
    header.className = 'notif-header';

    const title = document.createElement('span');
    title.textContent = `${factory.channelLabel} (${factory.productName})`;

    const badge = document.createElement('span');
    badge.className = 'mono';
    badge.textContent = factory.badge;

    header.appendChild(title);
    header.appendChild(badge);

    const body = document.createElement('div');
    body.className = 'notif-body';

    const meta = document.createElement('span');
    meta.className = 'notif-meta mono';
    meta.textContent = factory.metaLabel;

    const bubble = document.createElement('div');
    bubble.className = 'notif-bubble';

    const msgP = document.createElement('p');
    msgP.className = 'notif-message';
    msgP.textContent = messageText;

    bubble.appendChild(msgP);
    body.appendChild(meta);
    body.appendChild(bubble);

    card.appendChild(header);
    card.appendChild(body);
    container.appendChild(card);
  }

  /* =========================================================
     PANTALLA FINAL: RESUMEN Y COMPARTIR
     ========================================================= */
  function renderSummary() {
    const name = state.studentName.trim() || 'Ingeniero/a de Software';
    $('#cert-student-name').textContent = name;

    const precision =
      state.totalAttempts > 0
        ? Math.round((state.correctAttempts / state.totalAttempts) * 100)
        : 100;

    $('#stat-precision').textContent = `${precision}%`;
    $('#stat-channels').textContent = `${state.testedFactories.size} / 3`;
  }

  async function shareResult() {
    const name = state.studentName.trim() || 'Ingeniero/a de Software';
    const precision =
      state.totalAttempts > 0
        ? Math.round((state.correctAttempts / state.totalAttempts) * 100)
        : 100;

    const summaryText = `🏆 ${name} completó 3/3 Retos en Factory Method Lab (${precision}% de precisión) — Modelado de Software: ${window.location.href}`;
    const statusEl = $('#share-status');

    try {
      if (navigator.share) {
        await navigator.share({
          title: 'Factory Method Lab — Logro Completado',
          text: summaryText,
          url: window.location.href
        });
        statusEl.textContent = 'Resultado compartido correctamente.';
        return;
      }

      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(summaryText);
        statusEl.textContent = 'Resumen copiado al portapapeles para compartir.';
        return;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }

    statusEl.textContent = summaryText;
  }

  function resetAllLab() {
    state.unlockedStep = 1;
    state.totalAttempts = 0;
    state.correctAttempts = 0;
    $('#share-status').textContent = '';

    initReto1();
    initReto2();
    initReto3();
    goToStep(0);
  }

  /* =========================================================
     MODAL QR PARA EL EXPOSITOR (qrcodejs)
     ========================================================= */
  function openQrModal() {
    const modal = $('#qr-modal');
    const container = $('#qrcode-container');
    const urlText = $('#qr-url-text');
    const currentUrl = window.location.href;

    state.lastFocusedBeforeModal = document.activeElement;
    urlText.textContent = currentUrl;
    container.innerHTML = '';

    if (typeof window.QRCode === 'function') {
      state.qrInstance = new window.QRCode(container, {
        text: currentUrl,
        width: 220,
        height: 220,
        colorDark: '#0B0F19',
        colorLight: '#FFFFFF',
        correctLevel: window.QRCode.CorrectLevel.M
      });
    } else {
      const fallback = document.createElement('p');
      fallback.style.color = '#0B0F19';
      fallback.style.fontSize = '0.9rem';
      fallback.textContent =
        'No se pudo cargar qrcodejs. Comparte directamente la URL de abajo.';
      container.appendChild(fallback);
    }

    modal.hidden = false;
    $('#close-qr-btn').focus();
  }

  function closeQrModal() {
    const modal = $('#qr-modal');
    modal.hidden = true;
    if (state.lastFocusedBeforeModal && typeof state.lastFocusedBeforeModal.focus === 'function') {
      state.lastFocusedBeforeModal.focus();
    }
  }

  /* =========================================================
     INICIALIZACIÓN DE EVENTOS
     ========================================================= */
  function bindEvents() {
    // Onboarding
    $('#onboarding-form').addEventListener('submit', (event) => {
      event.preventDefault();
      state.studentName = $('#student-name').value.trim();
      goToStep(1);
    });

    // Stepper Navigation
    for (let step = 0; step <= 4; step += 1) {
      const btn = $(`#step-btn-${step}`);
      if (btn) {
        btn.addEventListener('click', () => goToStep(step));
      }
    }

    // Reto 1
    $('#reto1-reset-btn').addEventListener('click', initReto1);
    $('#to-reto2-btn').addEventListener('click', () => goToStep(2));

    // Reto 2
    $('#verify-step2a-btn').addEventListener('click', verifyReto2A);
    $('#code-slot-btn').addEventListener('click', () => {
      const firstChoice = $('#snippet-choices-grid button');
      if (firstChoice && !firstChoice.disabled) firstChoice.focus();
    });
    $('#to-reto3-btn').addEventListener('click', () => goToStep(3));

    // Reto 3
    $('#run-sim-btn').addEventListener('click', runPolymorphismSimulation);
    $('#to-summary-btn').addEventListener('click', () => goToStep(4));

    // Summary
    $('#share-result-btn').addEventListener('click', shareResult);
    $('#restart-lab-btn').addEventListener('click', resetAllLab);

    // QR Modal
    $('#open-qr-btn').addEventListener('click', openQrModal);
    $('#close-qr-btn').addEventListener('click', closeQrModal);
    $('#qr-modal').addEventListener('click', (event) => {
      if (event.target === $('#qr-modal')) closeQrModal();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !$('#qr-modal').hidden) {
        closeQrModal();
      }
    });
    $('#copy-url-btn').addEventListener('click', async () => {
      const btn = $('#copy-url-btn');
      try {
        await navigator.clipboard.writeText(window.location.href);
        btn.textContent = '¡Copiado!';
        setTimeout(() => {
          btn.textContent = 'Copiar URL';
        }, 1600);
      } catch (_err) {
        btn.textContent = 'Selecciona la URL';
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    bindEvents();
    initReto1();
    initReto2();
    initReto3();
    updateProgressUI();
  });
})();
