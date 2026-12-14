import React, { useEffect, useRef } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import { LatLngLiteral, MonteCarloSummary, OptimalAimResult } from '../types/golf';

interface DispersionMapOverlayProps {
  visible: boolean;
  simulation: MonteCarloSummary | null;
  optimalAim: OptimalAimResult | null;
  showOptimalMarker: boolean;
  currentTarget: LatLngLiteral;
}

const LIE_COLORS: Record<string, string> = {
  green: '#16A34A',
  bunker: '#D97706',
  penalty: '#DC2626',
  fairway: '#84CC16',
  rough: '#94A3B8',
};

export const DispersionMapOverlay: React.FC<DispersionMapOverlayProps> = ({
  visible,
  simulation,
  optimalAim,
  showOptimalMarker,
  currentTarget,
}) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');

  // Store all imperative SDK instances strictly in refs (never useState)
  const ellipse1Ref = useRef<google.maps.Polygon | null>(null);
  const ellipse2Ref = useRef<google.maps.Polygon | null>(null);
  const scatterDotsRef = useRef<google.maps.Circle[]>([]);
  const optimalRingRef = useRef<google.maps.Circle | null>(null);
  const optimalVectorRef = useRef<google.maps.Polyline | null>(null);

  useEffect(() => {
    const clearAll = () => {
      if (ellipse1Ref.current) {
        ellipse1Ref.current.setMap(null);
        ellipse1Ref.current = null;
      }
      if (ellipse2Ref.current) {
        ellipse2Ref.current.setMap(null);
        ellipse2Ref.current = null;
      }
      scatterDotsRef.current.forEach((dot) => dot.setMap(null));
      scatterDotsRef.current = [];
      if (optimalRingRef.current) {
        optimalRingRef.current.setMap(null);
        optimalRingRef.current = null;
      }
      if (optimalVectorRef.current) {
        optimalVectorRef.current.setMap(null);
        optimalVectorRef.current = null;
      }
    };

    clearAll();

    if (!map || !mapsLib || !visible || !simulation) {
      return clearAll;
    }

    // 1. 2-Sigma (95% Confidence) Dispersion Ellipse
    if (simulation.ellipse2Sigma.points.length >= 3) {
      ellipse2Ref.current = new google.maps.Polygon({
        paths: simulation.ellipse2Sigma.points,
        strokeColor: '#A3E635',
        strokeOpacity: 0.75,
        strokeWeight: 1.5,
        fillColor: '#8FB062',
        fillOpacity: 0.14,
        clickable: false,
        geodesic: true,
        zIndex: 22,
        map,
      });
    }

    // 2. 1-Sigma (68% Confidence) Core Dispersion Ellipse
    if (simulation.ellipse1Sigma.points.length >= 3) {
      ellipse1Ref.current = new google.maps.Polygon({
        paths: simulation.ellipse1Sigma.points,
        strokeColor: '#ECFCCB',
        strokeOpacity: 0.9,
        strokeWeight: 2,
        fillColor: '#4D7C0F',
        fillOpacity: 0.24,
        clickable: false,
        geodesic: true,
        zIndex: 24,
        map,
      });
    }

    // 3. Subsampled Monte Carlo landing scatter cloud (max 140 dots for crisp 60fps panning)
    const maxDots = 140;
    const step = Math.max(1, Math.floor(simulation.trials.length / maxDots));
    for (let i = 0; i < simulation.trials.length; i += step) {
      const trial = simulation.trials[i];
      const color = LIE_COLORS[trial.lie] || '#94A3B8';
      const dot = new google.maps.Circle({
        center: trial.landingPos,
        radius: 0.65, // ~0.65 meters visual scatter dot
        strokeColor: '#FFFFFF',
        strokeOpacity: 0.7,
        strokeWeight: 0.7,
        fillColor: color,
        fillOpacity: 0.88,
        clickable: false,
        zIndex: 26,
        map,
      });
      scatterDotsRef.current.push(dot);
    }

    // 4. Optimal Aimpoint Ring & Vector from current target
    if (showOptimalMarker && optimalAim) {
      optimalRingRef.current = new google.maps.Circle({
        center: optimalAim.optimalPosition,
        radius: 2.2,
        strokeColor: '#FACC15',
        strokeOpacity: 1,
        strokeWeight: 2.5,
        fillColor: '#FACC15',
        fillOpacity: 0.28,
        clickable: false,
        zIndex: 30,
        map,
      });

      optimalVectorRef.current = new google.maps.Polyline({
        path: [currentTarget, optimalAim.optimalPosition],
        geodesic: true,
        strokeColor: '#FACC15',
        strokeOpacity: 0.9,
        strokeWeight: 2,
        icons: [
          {
            icon: {
              path: 'M 0,-1 0,1',
              strokeOpacity: 1,
              scale: 2.2,
              strokeColor: '#FACC15',
            },
            offset: '0',
            repeat: '8px',
          },
        ],
        clickable: false,
        zIndex: 29,
        map,
      });
    }

    return clearAll;
  }, [
    map,
    mapsLib,
    visible,
    simulation,
    optimalAim,
    showOptimalMarker,
    currentTarget.lat,
    currentTarget.lng,
  ]);

  return null;
};
