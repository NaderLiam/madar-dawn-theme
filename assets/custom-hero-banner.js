if (!customElements.get('custom-hero-banner')) {
  customElements.define(
    'custom-hero-banner',
    class CustomHeroBanner extends HTMLElement {
      constructor() {
        super();
        this.desktopMql = window.matchMedia('(min-width: 750px)');
        this.reducedMotionMql = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.activeSlot = null;
        this.activeVideo = null;
        this.userPaused = false;
        this.boundOnViewportChange = this.onViewportChange.bind(this);
        this.boundOnReducedMotionChange = this.onReducedMotionChange.bind(this);
        this.boundOnToggleClick = this.onToggleClick.bind(this);
      }

      connectedCallback() {
        this.videoHost = this.querySelector('[data-hero-video-host]');
        this.toggleButton = this.querySelector('[data-hero-playback-toggle]');
        this.templates = {
          desktop: this.querySelector('template[data-hero-video-template="desktop"]'),
          mobile: this.querySelector('template[data-hero-video-template="mobile"]'),
        };

        if (!this.videoHost || (!this.templates.desktop && !this.templates.mobile)) return;

        if (this.toggleButton) {
          this.toggleButton.addEventListener('click', this.boundOnToggleClick);
        }

        this.addMediaQueryListener(this.desktopMql, this.boundOnViewportChange);
        this.addMediaQueryListener(this.reducedMotionMql, this.boundOnReducedMotionChange);

        this.syncVideo();
      }

      disconnectedCallback() {
        if (this.toggleButton) {
          this.toggleButton.removeEventListener('click', this.boundOnToggleClick);
        }

        this.removeMediaQueryListener(this.desktopMql, this.boundOnViewportChange);
        this.removeMediaQueryListener(this.reducedMotionMql, this.boundOnReducedMotionChange);

        this.teardownVideo();
      }

      addMediaQueryListener(mql, listener) {
        if (typeof mql.addEventListener === 'function') {
          mql.addEventListener('change', listener);
        } else if (typeof mql.addListener === 'function') {
          mql.addListener(listener);
        }
      }

      removeMediaQueryListener(mql, listener) {
        if (typeof mql.removeEventListener === 'function') {
          mql.removeEventListener('change', listener);
        } else if (typeof mql.removeListener === 'function') {
          mql.removeListener(listener);
        }
      }

      getTargetSlot() {
        if (this.desktopMql.matches) {
          return this.templates.desktop ? 'desktop' : null;
        }
        if (this.templates.mobile) return 'mobile';
        return this.templates.desktop ? 'desktop' : null;
      }

      onViewportChange() {
        this.syncVideo();
      }

      onReducedMotionChange() {
        if (this.reducedMotionMql.matches) {
          if (this.activeVideo && !this.activeVideo.paused) {
            this.activeVideo.pause();
          }
          this.updateToggleUI(true);
        } else if (!this.userPaused) {
          this.syncVideo();
        }
      }

      onToggleClick() {
        const targetSlot = this.getTargetSlot();
        if (!targetSlot) return;

        if (!this.activeVideo || this.activeSlot !== targetSlot) {
          this.userPaused = false;
          this.mountAndPlay(targetSlot);
          return;
        }

        if (this.activeVideo.paused) {
          this.userPaused = false;
          this.attemptPlay(this.activeVideo);
        } else {
          this.userPaused = true;
          this.activeVideo.pause();
          this.updateToggleUI(true);
        }
      }

      syncVideo() {
        const targetSlot = this.getTargetSlot();

        if (this.toggleButton) {
          this.toggleButton.hidden = !targetSlot;
        }

        if (!targetSlot) {
          this.teardownVideo();
          return;
        }

        if (this.activeSlot !== targetSlot) {
          this.teardownVideo();
        }

        if (this.userPaused || this.reducedMotionMql.matches) {
          this.updateToggleUI(true);
          return;
        }

        if (this.activeVideo && this.activeSlot === targetSlot) {
          if (this.activeVideo.paused) {
            this.attemptPlay(this.activeVideo);
          }
          return;
        }

        this.mountAndPlay(targetSlot);
      }

      mountAndPlay(slot) {
        const template = this.templates[slot];
        if (!template || !this.videoHost) return;

        this.teardownVideo();

        const fragment = template.content.cloneNode(true);
        const video = fragment.querySelector('video');
        if (!video) return;

        video.muted = true;
        video.defaultMuted = true;
        video.loop = true;
        video.playsInline = true;
        video.controls = false;
        video.autoplay = true;
        video.tabIndex = -1;
        video.setAttribute('muted', '');
        video.setAttribute('playsinline', '');
        video.setAttribute('aria-hidden', 'true');

        const markReady = () => {
          video.classList.add('is-ready');
        };

        video.addEventListener('loadeddata', markReady, { once: true });
        video.addEventListener('playing', () => {
          markReady();
          this.updateToggleUI(false);
        });
        video.addEventListener('play', () => {
          this.updateToggleUI(false);
        });
        video.addEventListener('pause', () => {
          this.updateToggleUI(true);
        });

        this.videoHost.appendChild(video);
        this.activeSlot = slot;
        this.activeVideo = video;

        this.attemptPlay(video);
      }

      attemptPlay(video) {
        const playPromise = video.play();
        if (playPromise && typeof playPromise.then === 'function') {
          playPromise
            .then(() => {
              if (this.activeVideo === video) {
                this.updateToggleUI(false);
              }
            })
            .catch(() => {
              if (this.activeVideo === video) {
                this.updateToggleUI(true);
              }
            });
        } else {
          this.updateToggleUI(video.paused);
        }
      }

      teardownVideo() {
        if (this.activeVideo) {
          this.activeVideo.pause();
          this.activeVideo.querySelectorAll('source').forEach((source) => {
            source.removeAttribute('src');
            source.remove();
          });
          this.activeVideo.removeAttribute('src');
          this.activeVideo.load();
          this.activeVideo.remove();
          this.activeVideo = null;
        }
        this.activeSlot = null;
      }

      updateToggleUI(isPaused) {
        if (!this.toggleButton) return;
        this.toggleButton.classList.toggle('is-paused', isPaused);
        const label = isPaused ? this.toggleButton.dataset.labelPlay : this.toggleButton.dataset.labelPause;
        if (label) {
          this.toggleButton.setAttribute('aria-label', label);
        }
      }
    }
  );
}
