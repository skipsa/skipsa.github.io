(() => {
  const config = window.GALLERY_CONFIG;
  const gallery = document.querySelector("#gallery");
  const status = document.querySelector("#status");
  const personSelect = document.querySelector("#person-select");
  const lightbox = document.querySelector("#lightbox");
  const lightboxImage = document.querySelector("#lightbox-image");
  const lightboxCaption = document.querySelector("#lightbox-caption");
  let votes = {};
  let activePhoto = 0;
  let photoCards = [];

  document.querySelector("#gallery-title").textContent = config.title;
  document.title = config.title;
  for (const person of config.people) {
    const option = document.createElement("option");
    option.value = person.id;
    option.textContent = person.name;
    personSelect.append(option);
  }

  const photos = config.photoFiles.map((filename, index) => {
    const n = String(index + 1).padStart(3, "0");
    const imageUrl = `${config.imageBaseUrl}${encodeURIComponent(filename)}`;
    return { id: `photo-${n}`, number: index + 1, filename, thumb: imageUrl, image: imageUrl };
  });

  function setStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle("error", isError);
  }

  function currentPerson() { return personSelect.value; }
  function currentVotes() { return votes[currentPerson()] || {}; }

  function renderVoteState() {
    const personVotes = currentVotes();
    let marked = 0;
    for (const card of photoCards) {
      const value = personVotes[card.photo.id] || "";
      if (value) marked++;
      card.up.setAttribute("aria-pressed", String(value === "up"));
      card.down.setAttribute("aria-pressed", String(value === "down"));
    }
    const selected = config.people.find(person => person.id === currentPerson());
    setStatus(selected ? `${marked} of ${photos.length} photos marked by ${selected.name}.` : "Choose your name to start voting.");
  }

  async function saveVote(photo, value, buttons) {
    const personId = currentPerson();
    if (!personId) return;
    const previous = votes[personId]?.[photo.id] || "";
    const next = previous === value ? "" : value;
    votes[personId] ||= {};
    if (next) votes[personId][photo.id] = next;
    else delete votes[personId][photo.id];
    renderVoteState();
    buttons.forEach(button => button.disabled = true);
    try {
      const response = await fetch(`${config.apiUrl.replace(/\/$/, "")}/api/vote`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ personId, photoId: photo.id, value: next || null })
      });
      if (!response.ok) throw new Error(`Save failed (${response.status})`);
      const result = await response.json();
      votes = result.votes || votes;
      renderVoteState();
    } catch (error) {
      if (previous) votes[personId][photo.id] = previous;
      else delete votes[personId][photo.id];
      renderVoteState();
      setStatus("Could not save this vote. Check your connection and try again.", true);
    } finally {
      buttons.forEach(button => button.disabled = false);
    }
  }

  function makeCard(photo) {
    const card = document.createElement("article");
    card.className = "photo-card";
    const frame = document.createElement("div");
    frame.className = "photo-frame";
    const image = document.createElement("img");
    image.src = photo.thumb;
    image.alt = `Photo ${photo.number}`;
    image.loading = "lazy";
    image.addEventListener("error", () => {
      image.remove();
      const placeholder = document.createElement("div");
      placeholder.className = "photo-placeholder";
      placeholder.textContent = `Photo ${String(photo.number).padStart(2, "0")}`;
      frame.prepend(placeholder);
    }, { once: true });
    image.addEventListener("click", () => openLightbox(photo.number - 1));
    frame.append(image);

    const footer = document.createElement("div");
    footer.className = "photo-footer";
    const number = document.createElement("span");
    number.className = "photo-number";
    number.textContent = `Photo ${String(photo.number).padStart(2, "0")}`;
    const buttonsWrap = document.createElement("div");
    buttonsWrap.className = "vote-buttons";
    const up = makeVoteButton("up", "Thumbs up", "👍");
    const down = makeVoteButton("down", "Thumbs down", "👎");
    up.addEventListener("click", () => saveVote(photo, "up", [up, down]));
    down.addEventListener("click", () => saveVote(photo, "down", [up, down]));
    buttonsWrap.append(up, down);
    footer.append(number, buttonsWrap);
    card.append(frame, footer);
    const item = { photo, card, up, down };
    photoCards.push(item);
    return card;
  }

  function makeVoteButton(value, label, icon) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "vote-button";
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-pressed", "false");
    button.textContent = icon;
    button.disabled = true;
    button.dataset.value = value;
    return button;
  }

  function showLightbox(index) {
    activePhoto = (index + photos.length) % photos.length;
    const photo = photos[activePhoto];
    lightboxImage.src = photo.image;
    lightboxImage.alt = `Photo ${photo.number}`;
    lightboxCaption.textContent = `Photo ${String(photo.number).padStart(2, "0")} · ${activePhoto + 1} of ${photos.length}`;
  }
  function openLightbox(index) {
    showLightbox(index);
    lightbox.hidden = false;
    document.body.style.overflow = "hidden";
  }
  function closeLightbox() {
    lightbox.hidden = true;
    document.body.style.overflow = "";
  }
  lightbox.querySelector(".lightbox-close").addEventListener("click", closeLightbox);
  lightbox.querySelector(".previous").addEventListener("click", () => showLightbox(activePhoto - 1));
  lightbox.querySelector(".next").addEventListener("click", () => showLightbox(activePhoto + 1));
  lightbox.addEventListener("click", event => { if (event.target === lightbox) closeLightbox(); });
  document.addEventListener("keydown", event => {
    if (lightbox.hidden) return;
    if (event.key === "Escape") closeLightbox();
    if (event.key === "ArrowLeft") showLightbox(activePhoto - 1);
    if (event.key === "ArrowRight") showLightbox(activePhoto + 1);
  });

  gallery.append(...photos.map(makeCard));
  personSelect.addEventListener("change", () => {
    for (const card of photoCards) { card.up.disabled = !currentPerson(); card.down.disabled = !currentPerson(); }
    renderVoteState();
  });

  async function start() {
    if (!config.apiUrl) {
      setStatus("Gallery layout is ready. Connect the vote-saving endpoint to enable voting.", true);
      return;
    }
    try {
      const response = await fetch(`${config.apiUrl.replace(/\/$/, "")}/api/votes`, { cache: "no-store" });
      if (!response.ok) throw new Error(`Load failed (${response.status})`);
      const result = await response.json();
      votes = result.votes || {};
      personSelect.disabled = false;
      setStatus("Choose your name to start voting.");
    } catch (error) {
      setStatus("Could not load saved votes. Refresh the page to try again.", true);
    }
  }
  start();
})();
