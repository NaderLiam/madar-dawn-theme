if (!customElements.get('custom-hero-banner')) {
  const PARALLAX_CONFIG = {
    subtle: { factor: 0.14, bleedRatio: 0.08, maxTravel: 56 },
    medium: { factor: 0.24, bleedRatio: 0.12, maxTravel: 88 },
  };

  customElements.define(
    'custom-hero-banner',
    class CustomHeroBanner extends HTMLElement {
      constructor() {
        super();
        this.desktopMql = window.matchMedia('(min-width: 750px)');
        this.reducedMotionMql = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.coarsePointerMql = window.matchMedia('(hover: none) and (pointer: coarse)');
        this.activeSlot = null;
        this.activeVideo = null;
        this.userPaused = false;
        this.hasVideo = false;

        this.parallaxMode = 'none';
        this.disableParallaxMobile = false;
        this.parallaxResizeObserver = null;
        this.parallaxListenersActive = false;
        this.parallaxRaf = null;
        this.cachedViewportWidth = 0;
        this.cachedViewportHeight = 0;
        this.cachedFrameHeight = 0;
        this.cachedMaxOffset = 0;
        this.lastOffsetY = null;
        this.sectionWrapper = null;
        this.curtainObserver = null;
        this.curtainCovered = false;

        this.boundOnViewportChange = this.onViewportChange.bind(this);
        this.boundOnReducedMotionChange = this.onReducedMotionChange.bind(this);
        this.boundOnToggleClick = this.onToggleClick.bind(this);
        this.boundOnParallaxScroll = this.scheduleParallaxUpdate.bind(this);
        this.boundOnResize = this.onResize.bind(this);
        this.boundOnOrientationChange = this.onOrientationChange.bind(this);
      }

      connectedCallback() {
        this.mediaFrame = this.querySelector('.custom-hero-banner__media');
        this.parallaxLayer = this.querySelector('[data-hero-parallax-layer]');
        this.sectionWrapper = this.closest('.shopify-section');
        this.videoHost = this.querySelector('[data-hero-video-host]');
        this.toggleButton = this.querySelector('[data-hero-playback-toggle]');
        this.templates = {
          desktop: this.querySelector('template[data-hero-video-template="desktop"]'),
          mobile: this.querySelector('template[data-hero-video-template="mobile"]'),
        };
        this.hasVideo = Boolean(this.videoHost && (this.templates.desktop || this.templates.mobile));

        this.addMediaQueryListener(this.desktopMql, this.boundOnViewportChange);
        this.addMediaQueryListener(this.reducedMotionMql, this.boundOnReducedMotionChange);
        this.addMediaQueryListener(this.coarsePointerMql, this.boundOnViewportChange);

        if (this.hasVideo) {
          if (this.toggleButton) {
            this.toggleButton.addEventListener('click', this.boundOnToggleClick);
          }
          this.syncVideo();
        }

        this.setupParallax();
      }

      disconnectedCallback() {
        if (this.toggleButton) {
          this.toggleButton.removeEventListener('click', this.boundOnToggleClick);
        }

        this.removeMediaQueryListener(this.desktopMql, this.boundOnViewportChange);
        this.removeMediaQueryListener(this.reducedMotionMql, this.boundOnReducedMotionChange);
        this.removeMediaQueryListener(this.coarsePointerMql, this.boundOnViewportChange);

        this.teardownVideo();
        this.teardownParallax();
        this.teardownCurtainState();
      }

      refresh() {
        this.parallaxMode = this.dataset.parallax || 'none';
        this.disableParallaxMobile = this.dataset.parallaxDisableMobile === 'true';

        if (this.hasVideo) {
          this.syncVideo();
        }

        this.syncCurtainState();
        this.syncParallax();
        if (this.isParallaxAllowed()) {
          this.measureParallax();
          this.updateParallax();
        }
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
        if (this.hasVideo) {
          this.syncVideo();
        }
        this.syncCurtainState();
        this.syncParallax();
      }

      onReducedMotionChange() {
        if (this.hasVideo) {
          if (this.reducedMotionMql.matches) {
            if (this.activeVideo && !this.activeVideo.paused) {
              this.activeVideo.pause();
            }
            this.updateToggleUI(true);
          } else if (!this.userPaused) {
            this.syncVideo();
          }
        }
        this.syncCurtainState();
        this.syncParallax();
      }

      setupParallax() {
        this.parallaxMode = this.dataset.parallax || 'none';
        this.disableParallaxMobile = this.dataset.parallaxDisableMobile === 'true';
        this.syncCurtainState();
        this.syncParallax();
      }

      isCurtainActive() {
        return (
          this.parallaxMode === 'curtain' &&
          !this.reducedMotionMql.matches &&
          !(this.disableParallaxMobile && !this.desktopMql.matches)
        );
      }

      syncCurtainState() {
        this.sectionWrapper = this.sectionWrapper || this.closest('.shopify-section');
        const isCurtainMode = this.parallaxMode === 'curtain';
        const active = this.isCurtainActive();

        this.classList.toggle('custom-hero-banner--curtain', isCurtainMode);
        if (this.sectionWrapper) {
          this.sectionWrapper.classList.toggle('custom-hero-banner-section--curtain', active);
        }
        document.body.classList.toggle(
          'has-hero-curtain',
          Boolean(document.querySelector('.shopify-section.custom-hero-banner-section--curtain'))
        );

        if (active && this.hasVideo) {
          this.setupCurtainVideoObserver();
        } else {
          this.teardownCurtainVideoObserver();
        }
      }

      setupCurtainVideoObserver() {
        if (this.curtainObserver) {
          this.curtainObserver.disconnect();
          this.curtainObserver = null;
        }

        const nextSection = this.sectionWrapper ? this.sectionWrapper.nextElementSibling : null;
        if (!nextSection || typeof IntersectionObserver !== 'function') {
          this.curtainCovered = false;
          return;
        }

        this.curtainObserver = new IntersectionObserver(
          (entries) => {
            const entry = entries[0];
            if (!entry) return;
            const covered = entry.isIntersecting || entry.boundingClientRect.top <= 2;
            if (covered === this.curtainCovered) return;
            this.curtainCovered = covered;

            if (covered) {
              if (this.activeVideo && !this.activeVideo.paused) {
                this.activeVideo.pause();
              }
            } else if (!this.userPaused && !this.reducedMotionMql.matches && this.activeVideo && this.activeVideo.paused) {
              this.attemptPlay(this.activeVideo);
            }
          },
          { rootMargin: '0px 0px -99% 0px', threshold: 0 }
        );

        this.curtainObserver.observe(nextSection);
      }

      teardownCurtainVideoObserver() {
        if (this.curtainObserver) {
          this.curtainObserver.disconnect();
          this.curtainObserver = null;
        }
        if (this.curtainCovered) {
          this.curtainCovered = false;
          if (!this.userPaused && !this.reducedMotionMql.matches && this.activeVideo && this.activeVideo.paused) {
            this.attemptPlay(this.activeVideo);
          }
        }
      }

      teardownCurtainState() {
        this.teardownCurtainVideoObserver();
        if (this.sectionWrapper) {
          this.sectionWrapper.classList.remove('custom-hero-banner-section--curtain');
        }
        document.body.classList.toggle(
          'has-hero-curtain',
          Boolean(document.querySelector('.shopify-section.custom-hero-banner-section--curtain'))
        );
      }

      isParallaxAllowed() {
        if (!this.parallaxLayer || !this.mediaFrame) return false;
        if (!(this.parallaxMode in PARALLAX_CONFIG)) return false;
        if (this.reducedMotionMql.matches) return false;
        if (this.coarsePointerMql.matches) return false;
        if (this.disableParallaxMobile && !this.desktopMql.matches) return false;
        return true;
      }

      measureParallax() {
        if (!this.isParallaxAllowed()) return;

        this.cachedViewportWidth = window.innerWidth || document.documentElement.clientWidth || 0;
        this.cachedViewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;

        const frameHeight = this.mediaFrame.offsetHeight;
        const layerHeight = this.parallaxLayer.offsetHeight;
        const config = PARALLAX_CONFIG[this.parallaxMode];
        const measuredBleed =
          layerHeight > frameHeight ? (layerHeight - frameHeight) / 2 : frameHeight * config.bleedRatio;
        const safeBleed = Math.max(0, measuredBleed - 2);

        this.cachedFrameHeight = frameHeight;
        this.cachedMaxOffset = Math.min(config.maxTravel, safeBleed);
      }

      onResize() {
        const currentWidth = window.innerWidth || document.documentElement.clientWidth || 0;
        if (!this.desktopMql.matches && currentWidth === this.cachedViewportWidth) return;
        this.measureParallax();
        this.scheduleParallaxUpdate();
      }

      onOrientationChange() {
        this.measureParallax();
        this.scheduleParallaxUpdate();
      }

      syncParallax() {
        if (!this.isParallaxAllowed()) {
          this.teardownParallax();
          return;
        }

        this.classList.add('is-parallax-active');
        this.attachParallaxListeners();

        if (typeof ResizeObserver === 'function' && !this.parallaxResizeObserver) {
          this.parallaxResizeObserver = new ResizeObserver(() => {
            this.measureParallax();
            this.scheduleParallaxUpdate();
          });
          this.parallaxResizeObserver.observe(this.mediaFrame);
        }

        this.measureParallax();
        this.updateParallax();
        this.scheduleParallaxUpdate();
      }

      attachParallaxListeners() {
        if (this.parallaxListenersActive) return;
        this.parallaxListenersActive = true;
        window.addEventListener('scroll', this.boundOnParallaxScroll, { passive: true });
        window.addEventListener('resize', this.boundOnResize, { passive: true });
        window.addEventListener('orientationchange', this.boundOnOrientationChange, { passive: true });
      }

      detachParallaxListeners() {
        if (!this.parallaxListenersActive) return;
        this.parallaxListenersActive = false;
        window.removeEventListener('scroll', this.boundOnParallaxScroll);
        window.removeEventListener('resize', this.boundOnResize);
        window.removeEventListener('orientationchange', this.boundOnOrientationChange);
      }

      scheduleParallaxUpdate() {
        if (this.parallaxRaf !== null) return;
        this.parallaxRaf = window.requestAnimationFrame(() => {
          this.parallaxRaf = null;
          this.updateParallax();
        });
      }

      updateParallax() {
        if (!this.isParallaxAllowed()) {
          this.teardownParallax();
          return;
        }

        if (this.cachedFrameHeight <= 0 || this.cachedViewportHeight <= 0) {
          this.measureParallax();
          if (this.cachedFrameHeight <= 0 || this.cachedViewportHeight <= 0) return;
        }

        const rect = this.mediaFrame.getBoundingClientRect();
        if (rect.bottom < -120 || rect.top > this.cachedViewportHeight + 120) return;

        const config = PARALLAX_CONFIG[this.parallaxMode];
        const maxOffset = this.cachedMaxOffset;
        const frameCenter = rect.top + this.cachedFrameHeight * 0.5;
        const viewportCenter = this.cachedViewportHeight * 0.5;
        const rawOffset = (viewportCenter - frameCenter) * config.factor;
        const clampedOffset = Math.max(-maxOffset, Math.min(maxOffset, rawOffset));
        const roundedOffset = Math.round(clampedOffset * 2) / 2;
        if (roundedOffset === this.lastOffsetY) return;
        this.lastOffsetY = roundedOffset;

        this.parallaxLayer.style.transform = `translate3d(0, ${roundedOffset}px, 0)`;
      }

      teardownParallax() {
        if (this.parallaxResizeObserver) {
          this.parallaxResizeObserver.disconnect();
          this.parallaxResizeObserver = null;
        }
        this.detachParallaxListeners();
        if (this.parallaxRaf !== null) {
          window.cancelAnimationFrame(this.parallaxRaf);
          this.parallaxRaf = null;
        }
        this.cachedFrameHeight = 0;
        this.cachedMaxOffset = 0;
        this.lastOffsetY = null;
        this.classList.remove('is-parallax-active');
        if (this.parallaxLayer) {
          this.parallaxLayer.style.transform = '';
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
          if (this.activeVideo.paused && !this.curtainCovered) {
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

        video.addEventListener(
          'loadedmetadata',
          () => {
            this.measureParallax();
            this.scheduleParallaxUpdate();
          },
          { once: true }
        );
        video.addEventListener('loadeddata', markReady, { once: true });
        video.addEventListener('playing', () => {
          markReady();
          this.updateToggleUI(false);
        });
        video.addEventListener('play', () => {
          this.updateToggleUI(false);
        });
        video.addEventListener('pause', () => {
          if (!this.curtainCovered) {
            this.updateToggleUI(true);
          }
        });

        this.videoHost.appendChild(video);
        this.activeSlot = slot;
        this.activeVideo = video;

        if (!this.curtainCovered) {
          this.attemptPlay(video);
        }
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

if (!window.__customHeroBannerSectionEventsBound) {
  window.__customHeroBannerSectionEventsBound = true;
  document.addEventListener('shopify:section:load', (event) => {
    if (!event.target) return;
    event.target.querySelectorAll('custom-hero-banner').forEach((banner) => {
      if (typeof banner.refresh === 'function') {
        banner.refresh();
      }
    });
  });
  document.addEventListener('shopify:section:reorder', () => {
    document.querySelectorAll('custom-hero-banner').forEach((banner) => {
      if (typeof banner.refresh === 'function') {
        banner.refresh();
      }
    });
  });
  window.addEventListener('load', () => {
    document.querySelectorAll('custom-hero-banner').forEach((banner) => {
      if (typeof banner.measureParallax === 'function') {
        banner.measureParallax();
      }
      if (typeof banner.scheduleParallaxUpdate === 'function') {
        banner.scheduleParallaxUpdate();
      }
    });
  });
}
